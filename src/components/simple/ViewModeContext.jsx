import { createContext, useContext } from "react";
import { VIEW_MODES } from "../../lib/simpleMode.js";

/** Decision LS-1: { mode, setMode } of this device; App.jsx is the only provider. */
export const ViewModeContext = createContext({ mode: VIEW_MODES.detailed, setMode: () => {} });

export function useViewMode() {
  const { mode, setMode } = useContext(ViewModeContext);
  return { isSimple: mode === VIEW_MODES.simple, setMode };
}
