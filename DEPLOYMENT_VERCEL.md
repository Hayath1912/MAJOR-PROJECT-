# Hosting EcoHoods on Vercel + Python ML Backend

Because EcoHoods runs an actual **Scikit-learn `RandomForestClassifier`**, stateful simulation physics, and optional **ESP32 USB Serial** telemetry in Python (`src/api_server.py`), the recommended architecture is:

1. **Frontend (React + Three.js 3D Digital Twin)** → Hosted on **Vercel** (`EcoHoods-ML/frontend`)
2. **Python Random Forest ML API** → Hosted on **Render** (`EcoHoods-ML/render.yaml`) *or* tunneled from your local machine for live ESP32 USB Serial demos.

---

## Step 1: Push Repository to GitHub

From inside `EcoHoods-ML`:

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin master
```

*(Note: `frontend/node_modules/` and `frontend/dist/` are already ignored in `.gitignore`.)*

---

## Step 2: Deploy the Python ML Backend (Render Free Tier)

1. Go to [render.com](https://render.com) → **New +** → **Blueprint** (or **Web Service**) and select your GitHub repository.
2. Render automatically reads `render.yaml` (or use Root Directory: `.`, Build Command: `pip install -r requirements.txt`, Start Command: `python -m src.api_server`).
3. Wait for the service to go live and copy its URL (for example: `https://ecohoods-ml-api.onrender.com`).
4. Verify `https://ecohoods-ml-api.onrender.com/api/health` returns `"status": "healthy"`.

*(For live classroom hardware demos with physical ESP32 plugged into your laptop over USB COM port: run `python -m src.api_server` locally and expose it over HTTPS via `cloudflared tunnel --url http://127.0.0.1:8000`.)*

---

## Step 3: Deploy the Frontend on Vercel

1. Go to [vercel.com](https://vercel.com) → **Add New… → Project** → Import your GitHub repository.
2. Under **Project Settings**:
   - **Root Directory**: `frontend` *(or `EcoHoods-ML/frontend` if pushing the outer workspace folder)*
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Under **Environment Variables**, add:
   - **Name**: `VITE_API_BASE_URL`
   - **Value**: `https://ecohoods-ml-api.onrender.com` *(your Render or Cloudflare Tunnel URL, with NO trailing slash)*
4. Click **Deploy**.

### Dynamic Backend URL Fallback
Even if you deploy the Vercel frontend first without `VITE_API_BASE_URL`, the banner at the top of the page includes a **Backend API URL** field where you can paste your Render or tunnel URL at runtime and click **Connect API**.
