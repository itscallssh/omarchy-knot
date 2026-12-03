// Loads Model.mjs (an ES module shared with QML) into node's CommonJS tests.
const fs = require("fs"), path = require("path")
const src = fs.readFileSync(path.join(__dirname, "..", "Model.mjs"), "utf8")
  .replace(/^export \{([\s\S]*?)\}\s*$/m, (m, names) => "module.exports = {" + names + "}")
const m = { exports: {} }
// QML runs modules in strict mode, so the tests do too.
new Function("module", '"use strict";\n' + src)(m)
module.exports = m.exports
