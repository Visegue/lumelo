module.exports = async function suno(req, res) {
  const {preview} = await import('../suno/preview.mjs');
  return preview(req, res);
};
