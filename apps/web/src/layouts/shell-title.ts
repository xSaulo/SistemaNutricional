import { createContext, useContext } from 'react';

/** Título de la sección abierta en el panel, para que la pantalla no lo repita debajo del encabezado (D141). */
export const ShellTitleContext = createContext<string | null>(null);
export const useShellTitle = () => useContext(ShellTitleContext);
