// Loads Model.mjs (an ES module shared with QML) into node's CommonJS tests.
const fs = require("fs"), path = require("path")
const src = fs.readFileSync(path.join(__dirname, "..", "Model.mjs"), "utf8")
  .replace(/^export \{([\s\S]*?)\}\s*$/m, (m, names) => "module.exports = {" + names + "}")
const m = { exports: {} }
new Function("module", src)(m)
module.exports = m.exports
