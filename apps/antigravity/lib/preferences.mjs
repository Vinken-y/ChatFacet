import { LANGUAGE_LABELS, MODE_LABELS } from "../core/nextai-translator.mjs";
export const LANGUAGES = ["auto", ...Object.keys(LANGUAGE_LABELS).filter((key) => key !== "auto")];
export const MODES = Object.keys(MODE_LABELS);
