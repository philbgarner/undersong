// The colour schemes, as plain data. palettes.test.ts checks that all of them can be read.

export const MODES = ['dark', 'light'] as const
export type Mode = (typeof MODES)[number]

export interface Palette {
  text: string
  textDim: string
  textStrong: string
  surface: string
  surfaceRaised: string
  border: string
  title: string
  accent: string
  accentText: string
  hover: string
  pressed: string
  disabled: string
  good: string
  warning: string
  danger: string
  info: string
}

export interface Scheme {
  id: string
  name: string
  palette: Palette
}

/** Warnings in the log keep their colour when the scheme changes, so it has to suit all of them. */
export const LOG_WARNING = '#b06400'

/** The first of each is the default. */
export const SCHEMES: Readonly<Record<Mode, readonly [Scheme, ...Scheme[]]>> = {
  dark: [
    {
      id: 'amber',
      name: 'Amber',
      palette: {
        text: '#c0c0c0', textDim: '#787878', textStrong: '#ffffff', surface: '#0c0c0e', surfaceRaised: '#1a1a1e', border: '#5a5a60',
        title: '#ffb000', accent: '#ffb000', accentText: '#0c0c0e', hover: '#2c2c32', pressed: '#44444c', disabled: '#505054',
        good: '#6abf40', warning: '#e8a020', danger: '#e04830', info: '#4a9fd8',
      },
    },
    {
      id: 'phosphor',
      name: 'Phosphor',
      palette: {
        text: '#4fd66a', textDim: '#2f9448', textStrong: '#b8ffc4', surface: '#04100a', surfaceRaised: '#0a2014', border: '#24703a',
        title: '#8dffa0', accent: '#8dffa0', accentText: '#04100a', hover: '#12341f', pressed: '#1c4e2f', disabled: '#1f5a31',
        good: '#8dffa0', warning: '#d8d040', danger: '#ff7050', info: '#50d0d0',
      },
    },
    {
      id: 'commander',
      name: 'Commander',
      palette: {
        text: '#c4d0f0', textDim: '#8090c0', textStrong: '#ffffff', surface: '#081038', surfaceRaised: '#142058', border: '#4a64b0',
        title: '#ffe860', accent: '#50d8e8', accentText: '#081038', hover: '#20307a', pressed: '#30449c', disabled: '#506098',
        good: '#60e080', warning: '#ffc040', danger: '#ff7868', info: '#50d8e8',
      },
    },
    {
      id: 'crypt',
      name: 'Crypt',
      palette: {
        text: '#ccc0d8', textDim: '#8a7a9c', textStrong: '#ffffff', surface: '#120c1a', surfaceRaised: '#20162e', border: '#5e4a78',
        title: '#d08cff', accent: '#d08cff', accentText: '#120c1a', hover: '#322244', pressed: '#48325f', disabled: '#58486a',
        good: '#70cf90', warning: '#f0b050', danger: '#ff6880', info: '#70a8ff',
      },
    },
    {
      id: 'ember',
      name: 'Ember',
      palette: {
        text: '#dcc4b4', textDim: '#967868', textStrong: '#fff4ea', surface: '#160a07', surfaceRaised: '#28140e', border: '#74463a',
        title: '#ff8050', accent: '#ff8050', accentText: '#160a07', hover: '#3c2018', pressed: '#563024', disabled: '#624840',
        good: '#a8c850', warning: '#ffc050', danger: '#ff5848', info: '#70b8d0',
      },
    },
  ],
  light: [
    {
      id: 'paper',
      name: 'Paper',
      palette: {
        text: '#2a2a2e', textDim: '#66645c', textStrong: '#000000', surface: '#f2efe6', surfaceRaised: '#e0dccf', border: '#8a877c',
        title: '#8a4500', accent: '#a85200', accentText: '#ffffff', hover: '#d0cbba', pressed: '#b8b2a0', disabled: '#a09c90',
        good: '#2a751a', warning: '#965800', danger: '#b02818', info: '#1f6a9c',
      },
    },
    {
      id: 'daylight',
      name: 'Daylight',
      palette: {
        text: '#20262e', textDim: '#5a6470', textStrong: '#000000', surface: '#f8fafc', surfaceRaised: '#e4eaf0', border: '#8494a4',
        title: '#0b57a4', accent: '#0b62b8', accentText: '#ffffff', hover: '#d0dbe6', pressed: '#b4c4d4', disabled: '#9aa6b2',
        good: '#1f7a3c', warning: '#8f5a00', danger: '#b82424', info: '#0b62b8',
      },
    },
    {
      id: 'mint',
      name: 'Mint',
      palette: {
        text: '#1c2e28', textDim: '#4e6a60', textStrong: '#000000', surface: '#eef7f1', surfaceRaised: '#d8eade', border: '#76998a',
        title: '#0a6650', accent: '#0a705a', accentText: '#ffffff', hover: '#c2dccc', pressed: '#a6c8b4', disabled: '#92aa9e',
        good: '#23772f', warning: '#865800', danger: '#b02a2a', info: '#1a6890',
      },
    },
    {
      id: 'rose',
      name: 'Rose',
      palette: {
        text: '#34222a', textDim: '#765a66', textStrong: '#000000', surface: '#fbf1f3', surfaceRaised: '#f0dce1', border: '#a88690',
        title: '#a02350', accent: '#ac2858', accentText: '#ffffff', hover: '#e6c8d0', pressed: '#d2acb8', disabled: '#b49aa2',
        good: '#2f7440', warning: '#8c5400', danger: '#b42020', info: '#2c6498',
      },
    },
    {
      id: 'sepia',
      name: 'Sepia',
      palette: {
        text: '#3a2a18', textDim: '#6e5638', textStrong: '#1c1008', surface: '#efe0c2', surfaceRaised: '#dfcca6', border: '#947a54',
        title: '#7a2e14', accent: '#8a3418', accentText: '#fff6e4', hover: '#d0ba8e', pressed: '#baa274', disabled: '#a08a64',
        good: '#3f6a14', warning: '#7a4800', danger: '#9c2010', info: '#245c80',
      },
    },
  ],
}
