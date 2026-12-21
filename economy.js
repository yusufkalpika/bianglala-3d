// Akun orang tua = sesi login Ruang Main (rm-save.js, Supabase). Token dibaca dari sesi itu; rm-save yang memperbaruinya.
function ttToken() {
  try {
    const s = JSON.parse(localStorage.getItem('rm-session') || 'null');
    return s && s.access_token && s.expires_at - 30 > Date.now() / 1000 ? s.access_token : null;
  } catch (_) { return null; }
}
try { if (window.RM && window.RM.session) window.RM.session(); } catch (_) {}

// Jembatan Bianglala <-> TumbuhTahu Core (koin, model dan lampu terkunci, Garasi).
// Bila berkas inti gagal dimuat, game TETAP jalan: hanya model dan lampu gratis yang bisa dipilih.
// Pilihan model dan lampu terakhir dibaca dari Core; tidak ada progres lama yang disentuh.

export const GAME = 'bianglala';
// Harus sama dengan item free di catalog.json (dicek tes tumbuhtahu-core).
const FREE_MODELS = new Set(['ain', 'hr', 'tj', 'le', 'rr', 'fw']);
const FREE_MODE_COUNT = 12; // 12 lampu pertama (Terang … Warna-warni) gratis
const listeners = [];
let TT = null;
try {
  if (window.TumbuhTahu) {
    TT = window.TumbuhTahu.createDefault({
      apiBase: window.TT_API || '',
      devMode: !!window.TT_DEV,                  // HANYA untuk percobaan lokal
      getAuthToken: ttToken,
      onOpenAccount: () => location.assign('/masuk/?next=' + encodeURIComponent(location.pathname)),
    });
  }
} catch (e) { console.warn('[bianglala] TumbuhTahu Core gagal dimuat', e); TT = null; }

const find = (slot, key, val) => (TT ? TT.catalog.forGame(GAME).find((i) => i.slot === slot && i.meta && i.meta[key] === val) : null);
const modelItem = (id) => find('model', 'modelId', id);
const modeItem = (idx) => find('lampu', 'modeIndex', idx);

export const eco = {
  TT,
  paused: false,
  on(fn) { listeners.push(fn); },
  coins: () => (TT ? TT.coins() : 0),
  ownsModel: (id) => { if (!TT) return FREE_MODELS.has(id); const it = modelItem(id); return !!it && TT.owns(it.id); },
  ownsMode: (idx) => { if (!TT) return idx < FREE_MODE_COUNT; const it = modeItem(idx); return !!it && TT.owns(it.id); },

  /** Pilihan awal (sinkron): yang terakhir dipakai bila dimiliki, kalau tidak yang pertama. */
  start() {
    let model = 'ain', mode = 0;
    if (TT) {
      const m = TT.equipped(GAME, 'model'), l = TT.equipped(GAME, 'lampu');
      const mi = m && TT.catalog.get(m), li = l && TT.catalog.get(l);
      if (mi && mi.meta.modelId) model = mi.meta.modelId;
      if (li && li.meta.modeIndex != null) mode = li.meta.modeIndex;
    }
    return { model, mode };
  },
  afterStart() { if (TT) TT.init().catch(() => {}); },
  equipModel(id) { const it = modelItem(id); if (TT && it && TT.owns(it.id)) TT.profile.equip(GAME, it.id); },
  equipMode(idx) { const it = modeItem(idx); if (TT && it && TT.owns(it.id)) TT.profile.equip(GAME, it.id); },

  // Hadiah: tiap satu putaran penuh roda, dan tiap naik bianglala (paling cepat sekali per menit).
  _rot: 0,
  spin(rad) { if (!TT || this.paused) return; this._rot += rad; if (this._rot >= Math.PI * 2) { this._rot -= Math.PI * 2; TT.reward(GAME, 'putaran_selesai'); } },
  rode() { return TT ? TT.reward(GAME, 'naik_bianglala', `ride:${Math.floor(Date.now() / 60000)}`) : 0; },

  openGarage({ onPick, onOpen, onClose }) {
    if (!TT) return false;
    this.paused = true; onOpen?.();
    TT.openGarage(GAME, {
      title: 'Garasi', icon: '🎡',
      onEquip: (it) => onPick?.(it),
      onClose: () => { this.paused = false; onClose?.(); },
    });
    return true;
  },
};

if (TT) {
  const fire = () => listeners.forEach((fn) => { try { fn(); } catch (_) {} });
  TT.on('coins', fire); TT.on('owned', fire); TT.on('equip', fire);
}
