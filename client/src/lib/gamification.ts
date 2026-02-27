const STORAGE_KEY = "campaign_game_state";

export interface GameBadge {
  title: string;
  desc: string;
  t: number;
}

export interface GameState {
  xp: number;
  level: number;
  streak: number;
  badges: Record<string, GameBadge>;
  sound: boolean;
  lastActionDay: string | null;
}

const DEFAULT_STATE: GameState = {
  xp: 0,
  level: 1,
  streak: 0,
  badges: {},
  sound: true,
  lastActionDay: null,
};

function loadState(): GameState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    return { ...DEFAULT_STATE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function saveState(state: GameState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function xpNeeded(level: number): number {
  return 120 + (level - 1) * 80;
}

export function getGameState(): GameState {
  return loadState();
}

export function awardXP(amount: number): { state: GameState; leveledUp: boolean } {
  const state = loadState();
  const today = todayKey();
  const last = state.lastActionDay;

  if (!last) {
    state.streak = 1;
  } else if (last !== today) {
    const lastDate = new Date(last + "T00:00:00");
    const todayDate = new Date(today + "T00:00:00");
    const diffDays = Math.round((todayDate.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
    state.streak = diffDays === 1 ? state.streak + 1 : 1;
  }
  state.lastActionDay = today;

  state.xp += amount;
  const before = state.level;

  while (state.xp >= xpNeeded(state.level)) {
    state.xp -= xpNeeded(state.level);
    state.level += 1;
  }

  saveState(state);
  return { state, leveledUp: state.level > before };
}

export function earnBadge(key: string, title: string, desc: string): { earned: boolean; state: GameState } {
  const state = loadState();
  if (state.badges[key]) return { earned: false, state };
  state.badges[key] = { title, desc, t: Date.now() };
  saveState(state);
  return { earned: true, state };
}

export function getXPProgress(): { current: number; needed: number; percent: number } {
  const state = loadState();
  const needed = xpNeeded(state.level);
  return { current: state.xp, needed, percent: Math.round((state.xp / needed) * 100) };
}
