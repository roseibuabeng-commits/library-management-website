/**
 * OFFLINE STARTING STATE
 * ---------------------------------------------------------------------------
 * The library starts with an empty inventory. There are no pre-made books,
 * other reader accounts, staff accounts, passwords or administrator credentials. The first
 * administrator is created through /admin/setup.html, then shelves, books and
 * staff accounts are recorded by hand.
 *
 * The structure is kept as a seed payload so a fresh browser install and the
 * "Reset local data" action both produce exactly the same clean state.
 */
export const SEED_VERSION = 'offline-empty-v1';

export function buildSeedData() {
  return {
    version: SEED_VERSION,
    collections: {
      staff: [],
      books: [],
      bookCopies: [],
      shelves: [],
      activityLogs: [],
      adminAppointments: [],
      settings: []
    },
    accounts: [],
    files: []
  };
}
