import { createContext, useContext } from 'react'

// Mapa id → tarea de todo Workspace, para que cualquier fila sepa si su tarea espera a otra
// (candado) sin recibir la lista completa por props en cada nivel.
export const TaskIndexContext = createContext(null)
export const useTaskIndex = () => useContext(TaskIndexContext)
