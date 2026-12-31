export const BPM_MIN = 20
export const BPM_MAX = 400
export const ECHO_BEATS = { min: 0.125, max: 4 }
/** With more, the repeats would hardly end. */
export const ECHO_REPEAT_MAX = 0.8
export const REVERB_SECONDS = { min: 0.2, max: 8 }
export const REVERB_SIZE = { min: 0.2, max: 2.5 }
export const REVERB_TONE = { min: 0.1, max: 1 }
/** What can be heard. A filter at the end of it takes nothing away. */
export const FILTER_HERTZ = { min: 20, max: 20_000 }
