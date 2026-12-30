import { createTheme, type Theme } from 'atomic-tui'
import { MODES, SCHEMES, type Mode, type Scheme } from './palettes.ts'
import { useStored } from './useStored.ts'

// Made once: a new theme object repaints everything.
const themes = new Map<Scheme, Theme>()
for (const mode of MODES) for (const scheme of SCHEMES[mode]) themes.set(scheme, createTheme({ colors: { ...scheme.palette } }))

const DARK = SCHEMES.dark.map(({ id }) => id)
const LIGHT = SCHEMES.light.map(({ id }) => id)

/** The mode, and a colour scheme for each. The browser remembers all three. */
export function useColours() {
  const [mode, setMode] = useStored('theme', MODES, 'dark')
  const [dark, setDark] = useStored('theme.dark', DARK, SCHEMES.dark[0].id)
  const [light, setLight] = useStored('theme.light', LIGHT, SCHEMES.light[0].id)
  const find = (of: Mode, id: string) => SCHEMES[of].find((scheme) => scheme.id === id) ?? SCHEMES[of][0]
  const chosen: Record<Mode, Scheme> = { dark: find('dark', dark), light: find('light', light) }
  return {
    mode,
    setMode,
    chosen,
    choose: (of: Mode, id: string) => (of === 'dark' ? setDark(id) : setLight(id)),
    theme: themes.get(chosen[mode])!,
  }
}

export type Colours = ReturnType<typeof useColours>
