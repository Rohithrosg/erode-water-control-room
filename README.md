# Erode Water Control Room

**Live website:** https://rohithrosg.github.io/erode-water-control-room/

**3D Water Lab:** https://rohithrosg.github.io/erode-water-control-room/lab/


**Smart water treatment and El Niño prediction for Erode farms, using IoT and AI.**
Team VISION NEXTAI · HACKGEN 1.0 · Nandha Engineering College, Erode

The project tackles two problems at once:

1. **Pollution:** industrial wastewater from SIPCOT Perundurai and the Erode dyeing cluster reaches rivers, canals and wells.
2. **Drought:** the record 2026–27 El Niño weakens the monsoon, so farms in Erode get less dam and ground water.

Our answer is to treat the wastewater until it is safe for crops (pH 6.5–8.5), and to use AI to predict El Niño drought risk, so that clean water reaches the right field at the right time.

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

- Build three dams in their real places: Mettur, Bhavanisagar and Amaravathi. Set levels, gates, river water and farm water.
- Watch the Cauvery, Bhavani, Noyyal and Amaravathi join and run to the sea.
- Add factories in SIPCOT Perundurai and change pH, salt, dye, chemicals and chromium.
- Build a 9-step filter line and open every step to see the water before and after.
- Keep three water levels apart: settled water for road dust, normal filtered water for washing and toilets, high filtered water for the fields.
- Add filter plants to four towns, then bring the El Niño drought.
- Scroll or double click on any place to zoom there.

It has a 22-step guided build in English and Tamil, a full demo that runs by itself, and challenges. The neural networks from `model/` run inside it.

**What is real:** land heights ([AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)), rivers, canals, lakes and coast (© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL, through [Overture Maps](https://overturemaps.org)), land cover ([ESA WorldCover 2021](https://esa-worldcover.org), CC BY 4.0), published dam levels, and daily river flow from [Open-Meteo](https://open-meteo.com) (GloFAS model) when there is internet.
**What is simulated:** factory and town water, filter results and crop growth. Dams and buildings are drawn bigger than real, and heights 4 times taller.

On GitHub or offline, the lab's guide gives set answers. Live AI chat works only when it is opened as a Claude artifact.

Built with three.js (MIT), GSAP (standard free licence) and the Anek fonts (OFL). The 3D models come from `lab/blender/models.py`, made in Blender. The map comes from the scripts in `lab/blender/map/`.

## Web app pages

1. **3D map:** dams, rivers and canals, with untreated waste shown in red and clean water in green.
2. **Workflow:** click Sense, Collect, Predict, Treat or Supply to see each phase working live.
3. **Pollution:** gauges for each outlet and river point, plus an AI pollution analyst that returns a structured report.
4. **Wastewater:** an animated treatment plant, a 24-hour inflow chart, how much each stage removes, and the sources.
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
