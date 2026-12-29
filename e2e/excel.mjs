/** 拼一个最简单的 xlsx（不压缩的 zip）。sheets 是 {工作表名: 行[]} */
export function excel(sheets) {
  const all = Object.entries(sheets)
  const each = (f) => all.map(([name, rows], i) => f(i + 1, name, rows)).join('')
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const cell = (v, r, c) => (v === '' ? '' : `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const ns = 'http://schemas.openxmlformats.org'
  return zip({
    '[Content_Types].xml': `${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${each((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${each((i, name) => `<sheet name="${name}" sheetId="${i}" r:id="rId${i}"/>`)}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${ns}/package/2006/relationships">${each((i) => `<Relationship Id="rId${i}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`)}</Relationships>`,
    ...Object.fromEntries(all.map(([, rows], n) => [`xl/worksheets/sheet${n + 1}.xml`, `${head}<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`])),
  })
}

function zip(files) {
  const parts = []
  const index = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name)
    const body = Buffer.from(text)
    const h = Buffer.alloc(26)
    h.writeUInt16LE(20, 0)
    h.writeUInt32LE(crc(body), 10)
    h.writeUInt32LE(body.length, 14)
    h.writeUInt32LE(body.length, 18)
    h.writeUInt16LE(n.length, 22)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, body)
    const tail = Buffer.alloc(16)
    tail.writeUInt32LE(at, 12)
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h.subarray(0, 26), tail.subarray(2), n)
    at += 30 + n.length + body.length
  }
  const dir = Buffer.concat(index)
  const end = Buffer.alloc(18)
  const count = Object.keys(files).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(dir.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end])
}

function crc(b) {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return ~c >>> 0
}
