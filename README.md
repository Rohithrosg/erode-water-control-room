# Erode Water Control Room

**Live website:** https://rohithrosg.github.io/erode-water-control-room/

**3D Water Lab:** https://rohithrosg.github.io/erode-water-control-room/lab/


**Smart water treatment and El Niño prediction for Erode farms, using IoT and AI.**
Team VISION NEXTAI · HACKGEN 1.0 · Nandha Engineering College, Erode

The project tackles two problems at once:

1. **Pollution:** industrial wastewater from SIPCOT Perundurai and the Erode dyeing cluster reaches rivers, canals and wells.
2. **Drought:** the record 2026–27 El Niño weakens the monsoon, so farms in Erode get less dam and ground water.

Our answer is one big filter that stands **inside the flowing river**. The river passes nine layers. After the last layer the water is safe for fields, farms, village lakes and small rivers. It is not for drinking. AI predicts the El Niño drought risk and finds the best filter settings.

Nobody can stop El Niño. This project reduces what it does to Tamil Nadu: in a drought, used water is most of the river, so cleaning it keeps lakes full and crops alive.

## What's inside

| Folder | Contents |
| --- | --- |
| `web/index.html` | The control-room web app. It is a single file you can open in any browser. |
| `lab/` | **Erode Water Lab**, the 3D game version. Open `lab/index.html`. It works without internet. |
| `model/` | Dataset generator, training script and the trained model (`model.json`) |
| `data/` | A 5,000-row sample of the training data |
| `docs/` | The HACKGEN presentation (PowerPoint) |

## 3D Water Lab

A 3D map of the Cauvery basin, about 380 × 220 km, from the hills to the Bay of Bengal. You build and run the whole system by hand:

- **River filter:** a dam-like filter across the river with nine layers: trash rack, settling pool, limestone wall, air and bacteria, sand wall, coconut carbon wall, reed bed, salt membrane and UV light. Open every layer to see the water before and after.
- **Government waste site:** trucks take the mud, used carbon and salt to lined pits. Full pits are covered and planted.
- **Villages:** three small rivers carry the filtered water to six lakes and twelve fields.
- **Dams:** Mettur, Bhavanisagar and Amaravathi in their real places, with levels, gates and canals.
- **Pollution:** factories in SIPCOT Perundurai. Change pH, salt, dye, chemicals and chromium.
- **River factories:** twelve example factory areas and four cities, from Mettur to Poompuhar. Each one can get its own filter in the river. "Follow the water" shows the whole way in 16 stops.
- **Real view:** walk, fly a drone, ride a waste truck or float in a round boat, by day or night, in rain or mist. Double tap and hold turns the map around that place.
- **El Niño:** warm the sea and compare 60 days with and without the system.

It has a 22-step guided build in English and Tamil, a full demo that runs by itself, and challenges. The neural networks from `model/` run inside it.

**What is real:** land heights ([AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)), rivers, canals, lakes and coast (© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL, through [Overture Maps](https://overturemaps.org)), satellite land colours and land cover ([ESA WorldCover 2021](https://esa-worldcover.org), CC BY 4.0, contains modified Copernicus Sentinel data), published dam levels, and daily river flow from [Open-Meteo](https://open-meteo.com) (GloFAS model) when there is internet.
**What is simulated:** factory and town water, filter results and crop growth. The river filters and the waste site are proposals. The factory areas along the rivers are examples, not real companies. Dams, filter and buildings are drawn bigger than real, and heights 4 times taller.

On GitHub or offline, the lab's guide gives set answers. Live AI chat works only when it is opened as a Claude artifact.

Built with three.js (MIT), GSAP (standard free licence) and the Anek fonts (OFL). The 3D models come from `lab/blender/models.py`, made in Blender. The map comes from the scripts in `lab/blender/map/`. Tree, grass and soil pictures come from [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT); the crops and palms were made for this lab with `lab/blender/plants/`.

## Web app pages

1. **3D map:** dams, rivers and canals, with untreated waste in red, the filter inside the river, and filtered water in green.
2. **Workflow:** click Sense, Collect, Predict, Filter or Supply to see each phase working live.
3. **Pollution:** gauges for each outlet and river point, plus an AI pollution analyst that returns a structured report.
4. **River filter:** the river passing nine layers, trucks to the government waste site, a 24-hour inflow chart and the sources.
5. **Dams:** water levels for Bhavanisagar and Kodiveri.
6. **AI model:** live neural-network inference, training metrics, and in-browser fine-tuning on your own CSV.
7. **Predictions:** a live prediction stream, a 12-hour forecast, and download as CSV, JSON or a report.
8. **Data:** what is published, what is fetched live and what is simulated, with sources.

The AI analyst, live web fetch and downloads work when the app is opened as a Claude artifact. Everything else works in any browser.

## The AI model

Two small neural networks (scikit-learn MLP, layers 32 → 16) run directly in the browser:

| Model | Predicts | Test score |
| --- | --- | --- |
| COD soft sensor | COD (mg/L) from pH, TDS, conductivity, turbidity, colour, temperature, DO, hour and source type | R² 0.92, mean absolute error about 64 mg/L |
| Status classifier | safe / warning / over limit (CPCB discharge standards) | accuracy 98.0%, macro F1 0.94 |

Retrain the models:

```bash
cd model
pip install -r requirements.txt
python generate_data.py   # writes the 200,000-row simulated dataset
python train.py           # trains both models and writes model.json
```

Then paste the new `model.json` into the `<script id="mdl">` block in `web/index.html`.

## Honest data note

Real-time readings from industry outlets (OCEMS) go to TNPCB's Care Air Centre and are **not public**. So:

- **Simulated:** the training data and the live sensor streams. They are built from published ranges and CPCB/TNPCB limits.
- **Published:** El Niño (NOAA, WMO), rainfall (IMD), the Bhavanisagar level and Erode effluent volume. Each has its date and source in the app.
- **Fetched live:** the Live data button fetches today's El Niño, dam and rainfall values with AI web search.
- **Real readings:** once you have them, upload them on the AI model page to fine-tune the model, or replace `generate_data.py` with your dataset and retrain.

## Discharge and river limits used

| | pH | TDS | COD | BOD | DO |
| --- | --- | --- | --- | --- | --- |
| Industry discharge (CPCB) | 5.5–9.0 | ≤ 2,100 mg/L | ≤ 250 mg/L | ≤ 30 mg/L | n/a |
| River (TNPCB) | 6.5–8.5 | n/a | n/a | ≤ 3 mg/L | ≥ 5 mg/L |

## Sources

- NOAA Climate Prediction Center, ENSO diagnostic discussion: https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc.shtml
- WMO, El Niño/La Niña update (December 2026): https://wmo.int/media/news/record-breaking-el-nino-set-continue-until-least-march-2027
- TNPCB Care Air Centre (OCEMS): https://tnpcb.gov.in/careair-centre.php
- TNPCB polluted river stretches: https://tnpcb.gov.in/polluted-riverstretches.php
- Lok Sabha record on Erode dyeing effluent: https://eparlib.nic.in/bitstream/123456789/735192/1/2035.pdf
