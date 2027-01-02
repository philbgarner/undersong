export const BPM_MIN = 20
export const BPM_MAX = 400
export const ECHO_BEATS = { min: 0.125, max: 4 }
/** Of an echo that doesn't go by the beat. At its shortest the repeats melt into a tone. */
export const ECHO_SECONDS = { min: 0.001, max: 3 }
/** With more, the repeats would hardly end. */
export const ECHO_REPEAT_MAX = 0.8
export const REVERB_SECONDS = { min: 0.2, max: 8 }
export const REVERB_SIZE = { min: 0.2, max: 2.5 }
/** The low-pass of a room. At the end of it, it takes nothing away. */
export const REVERB_HERTZ = { min: 200, max: 20_000 }
/** What can be heard. A filter at the end of it takes nothing away. */
export const FILTER_HERTZ = { min: 20, max: 20_000 }
