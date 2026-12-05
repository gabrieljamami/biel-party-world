/** Every tunable number from PRD §4 and §13. Change balance here only (M9). */
export const BALANCE = {
  startCoins: 10,
  maxCoins: 999,
  maxStars: 99,
  /** coins a hazard / crusher / bomb knocks loose (scattered onto the 3 nearest spaces) */
  hitCoinLoss: 5,
  itemSlots: 3,
  starPrice: 20,
  starPriceDiscounted: 10,
  blueCoins: 3,
  redCoins: 3,
  lastRoundsCount: 5,
  luckyCoins: [5, 10] as const,
  chanceGiveCoins: 10,
  bridgeToll: 5,
  duelWagers: [5, 10, 20] as const,
  minigameFfaPayout: [10, 5, 2, 0] as const,
  /** free-for-all payout with 5–8 players (by placement) */
  minigameFfaPayoutBig: [10, 7, 5, 3, 2, 1, 0, 0] as const,
  minigameTeamPayout: 10,
  minigameCoinsLuckyWeights: { coins5: 4, coins10: 2, item: 3, swap: 1 },
  chanceWeights: { swapCoins: 4, giveCoins: 5, swapStars: 1 },
  chestContents: ['coins10', 'coins1', 'bomb'] as const,
  itemTable: [
    ['double_die', 3],
    ['thunder_dash', 4],
    ['key', 2],
    ['gem_warp', 2],
    ['star_compass', 1],
  ] as const,
  thunderBonus: 3,
  /** CPU board pacing (ms) so humans can follow. */
  cpuThinkMs: 350,
  /** a human who doesn't hit the die within this many seconds jumps automatically */
  autoHitSec: 10,
} as const;

export type ItemId = 'double_die' | 'thunder_dash' | 'key' | 'gem_warp' | 'star_compass';

export const ITEM_PRICES: Record<ItemId, number> = {
  double_die: 8,
  thunder_dash: 5,
  key: 10,
  gem_warp: 12,
  star_compass: 20,
};

export const ITEM_NAMES: Record<ItemId, string> = {
  double_die: 'Dado Duplo',
  thunder_dash: 'Arrancada Relâmpago',
  key: 'Chave',
  gem_warp: 'Gema de Teletransporte',
  star_compass: 'Bússola Estelar',
};

export const ITEM_DESCRIPTIONS: Record<ItemId, string> = {
  double_die: 'Role 2 dados e some os valores.',
  thunder_dash: '+3 casas depois da rolagem.',
  key: 'Abre as Portas da Chave (atalho).',
  gem_warp: 'Troca de lugar com um jogador aleatório.',
  star_compass: 'Teletransporta para perto da Torre da Estrela.',
};

export const SHOP_STOCK: ItemId[] = ['double_die', 'thunder_dash', 'key', 'gem_warp', 'star_compass'];

/** CPU minigame driver (TDD §16.2). */
export const CPU_DRIVER = {
  easy: { delayTicks: 27, noise: 0.3 },
  normal: { delayTicks: 15, noise: 0.15 },
  hard: { delayTicks: 7, noise: 0.05 },
  windowTicks: 12,
} as const;

/** Skill model for headless minigame simulation (TDD §15.2). */
export const SIM_SKILL = { easy: 0.35, normal: 0.55, hard: 0.75, human: 0.6, sigma: 0.22 } as const;
