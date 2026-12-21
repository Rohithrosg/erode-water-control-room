"""
Generate a simulated Erode industrial-wastewater dataset.

There is no public, large, real-time dataset of industry outlet readings in Erode:
OCEMS readings go to TNPCB's Care Air Centre and are not public. This script builds
a realistic SIMULATED dataset from published ranges so the model can be trained and
demonstrated. Replace it with real readings (same columns) as soon as you have them.

Ranges are based on typical values for textile dyeing, tannery, chemical and
bleaching effluent and on CPCB general discharge standards:
pH 5.5-9.0, TDS <= 2100 mg/L, COD <= 250 mg/L, BOD <= 30 mg/L.
"""
import numpy as np
import pandas as pd

SOURCES = {
    # name: (pH mean, pH sd, TDS mean, TDS sd, colour mean, turbidity mean, COD base, share)
    "textile_dyeing":    (6.0, 1.3, 3200, 900, 900, 120, 420, 0.30),
    "tannery":           (8.4, 0.8, 6000, 1500, 400, 180, 600, 0.12),
    "chemical":          (5.2, 1.2, 2700, 800, 250,  90, 360, 0.12),
    "bleaching":         (7.6, 0.9, 1900, 500, 150,  60, 220, 0.14),
    "treated_effluent":  (7.1, 0.3,  450, 120,  15,   4,  45, 0.22),
    "river_water":       (7.8, 0.4,  650, 200,  20,  12,  25, 0.10),
}

LIMITS = {"ph_lo": 5.5, "ph_hi": 9.0, "tds": 2100, "cod": 250, "bod": 30}


def make(n=200_000, seed=42):
    rng = np.random.default_rng(seed)
    names = list(SOURCES)
    shares = np.array([SOURCES[k][7] for k in names])
    src = rng.choice(len(names), size=n, p=shares / shares.sum())
    hour = rng.integers(0, 24, n)
    temp = 26 + 5 * np.sin((hour - 9) / 24 * 2 * np.pi) + rng.normal(0, 1.5, n)

    ph = np.empty(n); tds = np.empty(n); colour = np.empty(n); turb = np.empty(n); base = np.empty(n)
    for i, k in enumerate(names):
        m = src == i
        p = SOURCES[k]
        ph[m] = rng.normal(p[0], p[1], m.sum())
        tds[m] = np.abs(rng.normal(p[2], p[3], m.sum()))
        colour[m] = np.abs(rng.lognormal(np.log(p[4]), 0.45, m.sum()))
        turb[m] = np.abs(rng.lognormal(np.log(p[5]), 0.5, m.sum()))
        base[m] = p[6]
    ph = np.clip(ph, 2.5, 12.5)
    # production shifts: day shift loads are heavier
    shift = 1 + 0.25 * ((hour >= 8) & (hour <= 20))
    ec = tds / 0.64 * rng.normal(1, 0.03, n)          # µS/cm from TDS
    do = np.clip(7.5 - 0.0018 * colour - 0.006 * turb - 0.05 * (temp - 26) + rng.normal(0, 0.6, n), 0, 9)

    # COD rises with colour, turbidity, TDS and extreme pH
    cod = (base * shift * (0.55 + 0.00035 * colour + 0.0022 * turb + 0.00004 * tds)
           * (1 + 0.08 * np.abs(ph - 7)) * rng.lognormal(0, 0.18, n))
    bod = cod * np.clip(rng.normal(0.32, 0.06, n), 0.12, 0.6)

    over = ((ph < LIMITS["ph_lo"]) | (ph > LIMITS["ph_hi"])).astype(int) \
        + (tds > LIMITS["tds"]) + (cod > LIMITS["cod"]) + (bod > LIMITS["bod"])
    status = np.where(over == 0, "safe", np.where(over == 1, "warning", "over_limit"))

    df = pd.DataFrame({
        "source_type": np.array(names)[src], "hour": hour,
        "ph": ph.round(2), "tds_mg_l": tds.round(0), "ec_us_cm": ec.round(0),
        "turbidity_ntu": turb.round(1), "colour_ptco": colour.round(0),
        "temperature_c": temp.round(1), "do_mg_l": do.round(2),
        "cod_mg_l": cod.round(1), "bod_mg_l": bod.round(1), "status": status,
    })
    return df


if __name__ == "__main__":
    df = make()
    df.to_csv("erode_wastewater_simulated.csv", index=False)
    df.sample(5000, random_state=1).to_csv("erode_wastewater_sample_5k.csv", index=False)
    print(df.shape)
    print(df.status.value_counts(normalize=True).round(3))
