// The admission rules moved to src so the live route and the EvalPool builder share one copy.
// This path is kept because the builder and its test import it here.
export * from '../../src/intelligence/academic-filters.mjs';
