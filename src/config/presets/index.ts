import defaultPreset from './default.json';
import nightFilm from './night-film.json';
import neutralLookdev from './neutral-lookdev.json';
import longDrive from './long-drive.json';
import fogInterchange from './fog-interchange.json';
import heavyFog from './heavy-fog.json';

/** Built-in presets. Each is merged onto DEFAULT_CONFIG (partial presets are allowed). */
export const BUILTIN_PRESETS: Record<string, unknown> = {
  default: defaultPreset,
  'night-film': nightFilm,
  'neutral-lookdev': neutralLookdev,
  'long-drive': longDrive,
  'fog-interchange': fogInterchange,
  'heavy-fog': heavyFog,
};

/** The preset the Experience boots with. Change this to ship a different look. */
export const BOOT_PRESET = 'heavy-fog';
