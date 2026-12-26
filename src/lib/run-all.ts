/** Menjalankan tugas dengan paling banyak tiga permintaan bersamaan. */
export async function runAll<T extends object>(
  items: T[],
  task: (item: T) => Promise<void>,
) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        await task(next);
    }),
  );
}
