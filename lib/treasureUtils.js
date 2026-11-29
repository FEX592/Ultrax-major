function renderBoxes(boxes) {
  let text = "";
  for (let i = 1; i <= 30; i++) {
    if (boxes[i].opened) {
      text += boxes[i].item.emoji;
    } else {
      text += `${i.toString().padStart(2, "0")}🎁`;
    }
    if (i % 5 === 0) text += "\n";
    else text += " ";
  }
  return text;
}

function renderScores(players) {
  return players.map(p =>
    `@${p.id.split("@")[0]} - ${p.score} (${p.tries} left)`
  ).join("\n");
}

function mentionList(players) {
  return players.map(p => p.id);
}

module.exports = {
  renderBoxes,
  renderScores,
  mentionList
};
