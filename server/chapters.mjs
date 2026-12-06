export function parseChapters(value) {
  const rows = typeof value === 'string' ? JSON.parse(value)?.chapters : value;
  if (!Array.isArray(rows) || rows.length > 10000) throw new Error('Invalid chapters');
  return rows.filter(row => row.showInToc !== false && Number.isFinite(row.startTime) && row.startTime >= 0)
    .map(row => ({start: row.startTime, title: String(row.title || 'Chapter').replace(/<[^>]*>/g, '').slice(0, 2048)}))
    .sort((a,b) => a.start-b.start);
}
