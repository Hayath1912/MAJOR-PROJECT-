# Hosting EcoHoods on Vercel

Your Vercel project **`ecohoods-digital-twin`** (`prj_pcW9gS4h6FoKZSi5ReTzcvR0ZxKW`) is already created on Vercel (`hayath1912`) and configured to run **both** the React + Three.js 3D Digital Twin (`public/`) and the real Python FastAPI + Scikit-learn `RandomForestClassifier` API (`src.api_server:app`) in one unified Vercel deployment:

- [pyproject.toml](pyproject.toml) installs only the lean runtime packages (`fastapi`, `uvicorn`, `pandas`, `numpy`, `scikit-learn`, `joblib`, `pyserial`) and sets `entrypoint = "src.api_server:app"` + build script `python build_vercel.py`.
- [build_vercel.py](build_vercel.py) trains the Random Forest model, compiles `frontend/` (`npm run build`), copies static assets to `public/` for Vercel CDN, and prunes `node_modules`.
- [.vercelignore](.vercelignore) excludes `requirements.txt` (Streamlit/Matplotlib), `tests/`, and `dashboard/` from the Vercel upload so the Python function bundle stays under Vercel's 500 MB limit.

---

## Option A: Deploy Directly from This Folder (Fastest)

Because `npx vercel` CLI on Windows stores its own local session separately from the Antigravity Vercel plugin, run these 3 commands inside `EcoHoods-ML`:

```powershell
cd "EcoHoods-ML"
npx vercel login
npx vercel link --project ecohoods-digital-twin --yes
npx vercel --prod
```

---

## Option B: Deploy via GitHub Integration

1. Push `EcoHoods-ML` to a GitHub repository:
   ```powershell
   cd "EcoHoods-ML"
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin master
   ```
2. In the Vercel Dashboard → **`ecohoods-digital-twin`** → **Settings → Git**, connect that repository and deploy.

*(Note: USB Serial `Live Hardware` mode requires a local laptop connection and is not available in cloud deployments; `Manual Simulation` and `Automatic Cycle` work directly on Vercel.)*
