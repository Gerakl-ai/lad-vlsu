/**
 * QA_GLASS=1 добавляет glass=1 к URL группы для desktop/glass прогонов.
 */
function withGlassQuery(searchParams) {
  const glass =
    process.env.QA_GLASS === '1' ||
    process.env.QA_GLASS === 'true' ||
    /(?:^|&)glass=1(?:&|$)/.test(searchParams);
  const base = searchParams.startsWith('?') ? searchParams.slice(1) : searchParams;
  const parts = base ? base.split('&').filter(Boolean) : [];
  if (glass && !parts.some((p) => p === 'glass=1' || p.startsWith('glass=1'))) {
    parts.unshift('glass=1');
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

function groupScheduleUrl(root, groupNrec, instituteId) {
  const query = withGlassQuery(`group=${groupNrec}&institute=${instituteId}`);
  return new URL(query, root).href;
}

module.exports = { withGlassQuery, groupScheduleUrl };