export type ColorId = 'blue' | 'pink' | 'green' | 'orange' | 'purple' | 'yellow' | 'red' | 'teal';

export interface PlayerLook {
  name: string;
  color: ColorId;
  main: string;
  main2: string;
  ui: string;
  accessory: null | { asset: 'Star' | 'Fruit' | 'Heart'; bone: 'Torso' | 'Head'; scale: number };
  dieProfile: number[];
}

export const PLAYER_LOOKS: Record<ColorId, PlayerLook> = {
  blue: { name: 'Bloo', color: 'blue', main: '#3FA9F5', main2: '#8FD3FF', ui: '#3FA9F5', accessory: null, dieProfile: [1, 2, 3, 4, 5, 6] },
  pink: { name: 'Pip', color: 'pink', main: '#FF7EB6', main2: '#FFC2DA', ui: '#FF7EB6', accessory: { asset: 'Star', bone: 'Torso', scale: 0.12 }, dieProfile: [3, 3, 3, 3, 4, 4] },
  green: { name: 'Broto', color: 'green', main: '#6CCB4A', main2: '#B6EE9A', ui: '#6CCB4A', accessory: { asset: 'Fruit', bone: 'Head', scale: 0.35 }, dieProfile: [0, 0, 5, 5, 6, 7] },
  orange: { name: 'Brasa', color: 'orange', main: '#FF9A2E', main2: '#FFD08A', ui: '#FF9A2E', accessory: { asset: 'Heart', bone: 'Head', scale: 0.2 }, dieProfile: [1, 1, 2, 6, 6, 6] },
  purple: { name: 'Uva', color: 'purple', main: '#9B6BFF', main2: '#CDB6FF', ui: '#9B6BFF', accessory: { asset: 'Star', bone: 'Head', scale: 0.14 }, dieProfile: [2, 2, 2, 5, 5, 5] },
  yellow: { name: 'Sol', color: 'yellow', main: '#F5CF2F', main2: '#FFF0A0', ui: '#E8B90F', accessory: null, dieProfile: [0, 1, 4, 4, 6, 6] },
  red: { name: 'Rubi', color: 'red', main: '#E8453C', main2: '#FFA49E', ui: '#E8453C', accessory: { asset: 'Fruit', bone: 'Torso', scale: 0.3 }, dieProfile: [1, 3, 3, 3, 5, 6] },
  teal: { name: 'Menta', color: 'teal', main: '#22C3B5', main2: '#A6EEE7', ui: '#1FB3A6', accessory: { asset: 'Heart', bone: 'Torso', scale: 0.16 }, dieProfile: [2, 3, 3, 4, 4, 5] },
};

export const SLOT_COLORS: ColorId[] = ['blue', 'pink', 'green', 'orange', 'purple', 'yellow', 'red', 'teal'];
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 8;

export const UI_COLORS = {
  panel: 'rgba(20,24,32,0.72)',
  gold: '#FFC83D',
  blue: '#2F8CF0',
  red: '#E8453C',
  green: '#3DBE5A',
};

export const SPACE_COLORS = {
  blue: '#2F8CF0',
  red: '#E8453C',
  green: '#3DBE5A',
  chance: '#E8453C',
  hazard: '#B3302A',
  passing: '#F2C14E',
};
