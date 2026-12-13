# ZORAVEX Server + Admin Panel

## Deploy လုပ်နည်း (GitHub → Render)
1. ဒီ folder ထဲက file အကုန်လုံးကို GitHub repo အသစ်တစ်ခုမှာ တင်ပါ (node_modules မပါ)။
2. Render.com → **New +** → **Blueprint** → GitHub repo ရွေးပါ။ `render.yaml` က အလိုအလျောက် setup လုပ်ပေးမယ်။
   - ဒါမှမဟုတ် **New Web Service** → repo ရွေး → Build: `npm install` / Start: `npm start` / Plan: Free
3. Environment variables ထည့်ပါ:
   - `ADMIN_PASSWORD` = မင်း Admin password (Blueprint ဆိုရင် auto generate ဖြစ်မယ် — Render dashboard → Environment မှာ ကြည့်ပြီး မှတ်ထားပါ၊ ကိုယ်ကြိုက်တာ ပြောင်းထားတာ ပိုကောင်းတယ်)
   - `SESSION_SECRET` = ကျပန်း စာတန်းရှည်ရှည်
4. Deploy ပြီးရင် link ရမယ် — ဥပမာ `https://zoravex-server.onrender.com`
   - Admin Panel: `https://zoravex-server.onrender.com/admin`
   - API: `/api/heroes`, `/api/config`, `/api/custom`, `/api/effects/recall`, `/api/upgrade`, `/health`
   - Analytics: App က `POST /api/ping` (anonymous deviceId) နဲ့ `POST /api/download-track` ပို့တယ်၊ `data/analytics.json` မှာ သိမ်းတယ် (GitHub Sync ဖွင့်ထားရင် ၅ မိနစ်တစ်ခါ sync မယ်)
5. Render link ကို Muse ကို ပို့ပေးပါ — App က ဒီ server ကနေ data ယူအောင် ပြင်ပေးမယ်။

## Admin Panel မှာ လုပ်လို့ရတာ
- Dashboard — Hero/Skin အရေအတွက်၊ **User အရေအတွက်** (စုစုပေါင်း / ဒီနေ့ / အခု Online)၊ Skin Download အရေအတွက် (စုစုပေါင်း / ဒီနေ့)
- Heroes / Skins — ထည့်၊ ပြင် (ပုံ URL + download zip link)၊ ဖျက်၊ ရှာ
- Categories / Effects — Recall, Painted, Spawn, Eliminated, Emote, Trail, Upgrade item တွေ ထည့်/ပြင်/ဖျက်
- Custom — category ထည့်/ဖျက်
- App Config — Announcement ဖွင့်/ပိတ်၊ Maintenance (App ပိတ်)၊ Update အသိပေး၊ Contact link တွေ၊ Featured Skin
- Backup Export / Import — data အကုန် JSON file ထုတ်/သွင်း

## ⚠ Data ပျောက်နိုင်ခြေ (အရေးကြီး)
Render Free plan က file system က **ယာယီ**ပါ။ Server restart / redeploy ဖြစ်ရင် Admin က ပြင်ထားတာတွေ repo ထဲက မူလ data ကို ပြန်ရောက်သွားနိုင်တယ်။ ဖြေရှင်းနည်း ၂ ခု:
1. **GitHub Sync (အကြံပြုတယ်)** — Environment မှာ ထည့်ပါ:
   - `GITHUB_TOKEN` = GitHub Personal Access Token (repo contents write permission)
   - `GITHUB_REPO` = `username/repo-name`
   - (လိုရင်) `GITHUB_BRANCH=main`, `GITHUB_PATH_PREFIX=data` (repo root မှာ data folder ရှိရင်)
   ပြင်တိုင်း data file ကို GitHub repo ထဲ auto push လုပ်ပေးမယ်၊ restart ဖြစ်လည်း မပျောက်ဘူး။
2. **Backup Export** — ပြင်ပြီးတိုင်း Admin ကနေ Export နှိပ်ပြီး file သိမ်းထား၊ ပျောက်ရင် Import ပြန်သွင်း။

## မှတ်ချက်
- Render Free က သုံးသူမရှိရင် အိပ်ပျော်တယ် — ပထမဖွင့်ရင် ၃၀ စက္ကန့်လောက် ကြာနိုင်တယ်။
- Password ကို ဘယ်သူ့ကိုမှ မပေးပါနဲ့။ Admin link သိရုံနဲ့ ဝင်လို့မရဘူး၊ password လိုတယ်။
