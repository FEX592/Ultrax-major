const games = {};

function createGame(groupId) {
  const itemsPool = [
    ...Array(5).fill({ emoji: "👑", points: 10 }),
    ...Array(5).fill({ emoji: "💵", points: 10 }),
    ...Array(5).fill({ emoji: "💩", points: 0 }),
    ...Array(3).fill({ emoji: "💣", points: -20 }),
    ...Array(3).fill({ emoji: "💍", points: 15 }),
    ...Array(3).fill({ emoji: "🛩️", points: 20 }),
    ...Array(2).fill({ emoji: "🏆", points: 15 }),
    ...Array(3).fill({ emoji: "💰", points: 20 }),
    ...Array(1).fill({ emoji: "💎", points: 70, rare: true })
  ];

  // Shuffle items
  for (let i = itemsPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [itemsPool[i], itemsPool[j]] = [itemsPool[j], itemsPool[i]];
  }

  const boxes = {};
  for (let i = 1; i <= 30; i++) {
    boxes[i] = { opened: false, item: itemsPool[i - 1] };
  }

  games[groupId] = {
    active: true,
    started: false, // ✅ prevents double start
    players: [],
    boxes,
  };
}

function getGame(groupId) {
  return games[groupId];
}

function endGame(groupId) {
  delete games[groupId];
}

module.exports = {
  createGame,
  getGame,
  endGame
};
