import type { ClientModule } from 'claude-code'

// Draws nothing. The app tells only a drawing like this one whether its window is the one in use, so this passes it
// on to register.tsx: once when it appears, and at each change. `props` is new for each start of the mod, which
// makes a drawing that outlived a reload say it again.
const Watch: ClientModule<number, string> = (props, surface) => {
  const { Box } = surface.elements
  const said = `${props} ${surface.isWindowFocused}`
  if (surface.state !== said) {
    surface.setState(said)
    surface.post({ isWatched: surface.isWindowFocused })
  }

  return <Box width={0} height={0} />
}

export default Watch
