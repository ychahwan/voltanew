export function parseCsv(input) {
  const text = input.toString("utf8").replace(/^\uFEFF/, "");
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let touched = false;
  const pushRecord = () => {
    if (touched) records.push([...record, field]);
    record = [];
    field = "";
    touched = false;
    closedQuote = false;
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else field += char;
    } else if (char === '"') {
      if (field || closedQuote) throw new Error("Unexpected quote in CSV field");
      quoted = true;
      touched = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
      closedQuote = false;
      touched = true;
    } else if (char === "\n" || char === "\r") {
      pushRecord();
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else {
      if (closedQuote) throw new Error("Unexpected character after quoted CSV field");
      field += char;
      touched = true;
    }
  }
  if (quoted) throw new Error("Unclosed quoted CSV field");
  pushRecord();
  if (!records.length) return [];

  const [headers, ...rows] = records;
  if (new Set(headers).size !== headers.length || headers.some((header) => !header)) {
    throw new Error("CSV headers must be nonempty and unique");
  }
  return rows.map((row, index) => {
    if (row.length !== headers.length) throw new Error(`CSV row ${index + 2} has ${row.length} fields; expected ${headers.length}`);
    return Object.fromEntries(headers.map((header, column) => [header, row[column]]));
  });
}
