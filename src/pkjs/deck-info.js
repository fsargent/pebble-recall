// Keep account data out of the settings page. Show the full path when
// sibling branches contain identically named decks.
module.exports = function (d, _, decks) {
  var path = d.name,
    parent = d.parent_id,
    seen = [d.id];
  while (parent && seen.indexOf(parent) < 0) {
    var ancestor = decks.filter(function (x) {
      return x.id === parent;
    })[0];
    if (!ancestor) break;
    path = ancestor.name + " / " + path;
    seen.push(parent);
    parent = ancestor.parent_id;
  }
  var reason =
    d.synced || d.read_only
      ? "Manage linked or read-only decks at their source."
      : d.share_role && d.share_role !== "owner"
        ? "Only the deck owner can delete this deck."
        : decks.some(function (x) {
              return x.parent_id === d.id;
            })
          ? "Move or delete the subdecks first."
          : "";
  return {
    id: d.id,
    name: d.name,
    path: path,
    count: d.flashcard_count,
    due: d.effective_due_count,
    role: d.share_role || null,
    readOnly: !!(d.synced || d.read_only || d.share_role === "follower"),
    protectedReason: reason
  };
};
