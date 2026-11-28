const fs = require("fs");
const path = require("path");

const os = require("os");

// Vercel's filesystem is read-only except /tmp, and /tmp is wiped between
// deployments/cold starts, so saved templates are temporary there.
const FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), "templates.json")
  : path.join(__dirname, "..", "templates", "templates.json");

function ensureFile() {
  if (!fs.existsSync(FILE)) {
    fs.writeFileSync(FILE, "[]", "utf8");
  }
}

function all() {
  ensureFile();
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

function save(template) {
  ensureFile();
  const templates = all();
  const idx = templates.findIndex((t) => t.id === template.id);
  if (idx >= 0) {
    templates[idx] = template;
  } else {
    template.id = template.id || `tpl_${Date.now()}`;
    templates.push(template);
  }
  fs.writeFileSync(FILE, JSON.stringify(templates, null, 2), "utf8");
  return template;
}

function remove(id) {
  const templates = all().filter((t) => t.id !== id);
  fs.writeFileSync(FILE, JSON.stringify(templates, null, 2), "utf8");
}

function get(id) {
  return all().find((t) => t.id === id);
}

module.exports = { all, save, remove, get };
