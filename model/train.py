"""
Train the Erode water-quality models and export them for the web app.

Models (scikit-learn neural networks, small enough to run in the browser):
  1. COD soft sensor  - predicts COD (mg/L) from cheap sensor readings
                        (pH, TDS, EC, turbidity, colour, temperature, DO, hour, source).
  2. Status classifier - predicts safe / warning / over_limit.

Output: model.json (weights + scaler + metrics) read by web/index.html.
"""
import json
import time
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPRegressor, MLPClassifier
from sklearn.metrics import r2_score, mean_absolute_error, accuracy_score, confusion_matrix, f1_score
from sklearn.inspection import permutation_importance

from generate_data import make, SOURCES

NUM = ["ph", "tds_mg_l", "ec_us_cm", "turbidity_ntu", "colour_ptco", "temperature_c", "do_mg_l", "hour_sin", "hour_cos"]
SRC = list(SOURCES)
CLASSES = ["safe", "warning", "over_limit"]


def features(df):
    X = df.copy()
    X["hour_sin"] = np.sin(X.hour / 24 * 2 * np.pi)
    X["hour_cos"] = np.cos(X.hour / 24 * 2 * np.pi)
    for s in SRC:
        X["src_" + s] = (X.source_type == s).astype(float)
    cols = NUM + ["src_" + s for s in SRC]
    return X[cols].to_numpy(float), cols


def main():
    t0 = time.time()
    df = make(200_000)
    X, cols = features(df)
    y_cod = np.log1p(df.cod_mg_l.to_numpy())
    y_st = df.status.map({c: i for i, c in enumerate(CLASSES)}).to_numpy()

    Xtr, Xte, ctr, cte, str_, ste = train_test_split(X, y_cod, y_st, test_size=0.2, random_state=7, stratify=y_st)
    mu, sd = Xtr.mean(0), Xtr.std(0) + 1e-9
    nz = lambda A: (A - mu) / sd

    reg = MLPRegressor(hidden_layer_sizes=(32, 16), activation="relu", max_iter=60, early_stopping=True,
                       random_state=1, batch_size=512, learning_rate_init=2e-3)
    reg.fit(nz(Xtr), ctr)
    pred = np.expm1(reg.predict(nz(Xte)))
    true = np.expm1(cte)
    r2, mae = r2_score(true, pred), mean_absolute_error(true, pred)

    clf = MLPClassifier(hidden_layer_sizes=(32, 16), activation="relu", max_iter=60, early_stopping=True,
                        random_state=1, batch_size=512, learning_rate_init=2e-3)
    clf.fit(nz(Xtr), str_)
    sp = clf.predict(nz(Xte))
    acc, f1 = accuracy_score(ste, sp), f1_score(ste, sp, average="macro")
    cm = confusion_matrix(ste, sp).tolist()

    idx = np.random.default_rng(0).choice(len(Xte), 4000, replace=False)
    pi = permutation_importance(clf, nz(Xte[idx]), ste[idx], n_repeats=4, random_state=0)
    imp = sorted(zip(cols, pi.importances_mean), key=lambda t: -t[1])[:8]

    pack = lambda m: {"W": [w.round(6).tolist() for w in m.coefs_], "b": [b.round(6).tolist() for b in m.intercepts_]}
    out = {
        "name": "Erode water-quality models v1",
        "trained_at": time.strftime("%Y-%m-%d %H:%M"),
        "data": {"rows": int(len(df)), "train": int(len(Xtr)), "test": int(len(Xte)),
                 "kind": "simulated from published ranges (no public real-time outlet data)",
                 "class_share": df.status.value_counts(normalize=True).round(3).to_dict()},
        "features": cols, "sources": SRC, "classes": CLASSES,
        "scaler": {"mean": mu.round(6).tolist(), "std": sd.round(6).tolist()},
        "cod": {**pack(reg), "target": "log1p(COD mg/L)", "r2": round(r2, 4), "mae": round(mae, 2)},
        "status": {**pack(clf), "accuracy": round(acc, 4), "macro_f1": round(f1, 4), "confusion": cm},
        "importance": [[c, round(float(v), 4)] for c, v in imp],
        "loss_curve": {"cod": [round(x, 5) for x in reg.loss_curve_], "status": [round(x, 5) for x in clf.loss_curve_]},
        "seconds": round(time.time() - t0, 1),
    }
    json.dump(out, open("model.json", "w"))
    print(json.dumps({k: out[k] for k in ["data", "seconds"]}, indent=1))
    print("COD  R2", out["cod"]["r2"], "MAE", out["cod"]["mae"])
    print("STAT acc", out["status"]["accuracy"], "F1", out["status"]["macro_f1"])
    print("CM", cm)
    print("IMP", out["importance"])


if __name__ == "__main__":
    main()
