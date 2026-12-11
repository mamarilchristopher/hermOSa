/**
 * Hermosa OS version, paired between CHRIS and Claude.
 * Launched as v1.0.0 on Dec 2, 2026 (official v1 data from Dec 1, 2026; see src/lib/v1.ts).
 * From v1: v1.N.0 = a release with new features (with or without SQL), v1.N.P = fixes only.
 * SQL files keep their own running numbers (update-0110.sql, …), independent of the version.
 * Before launch it was v0.NN.P (NN = the latest update-00NN.sql the code needed).
 * Bump on every release and add a line to CHANGELOG.md.
 */
export const VERSION = "1.17.1";
