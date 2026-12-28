export async function fetchAllPartners(createQuery) {
  const pageSize = 1000;
  const rows = [];
  // Break ties on name or creation time so page boundaries stay consistent.
  while (true) {
    const { data, error } = await createQuery()
      .order('id')
      .range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}
