// Qué avisos (notificaciones push) recibe cada persona. Se guarda en users/{uid}.notifyPrefs
// ({ tareas: false, … }); lo que no está guardado cuenta como encendido. Quien envía el aviso (el
// servidor) respeta esto: ver server/push.js `categoryOf` — mantener las dos listas iguales.
export const NOTIFY_PREFS = [
  { id: 'mensajes', label: 'Mensajes', hint: 'Mensajes directos, grupos y canales con avisos activados.' },
  { id: 'menciones', label: 'Menciones e importantes', hint: 'Cuando te mencionan o marcan algo importante para ti.' },
  { id: 'llamadas', label: 'Llamadas', hint: 'Cuando alguien te llama.' },
  { id: 'tareas', label: 'Tareas', hint: 'Te asignan una tarea, comentan o cambian una que sigues.' },
  { id: 'clientes', label: 'Clientes', hint: 'Cambios en clientes que sigues y contratos por vencer.' },
  { id: 'comunidad', label: 'Comunidad', hint: 'Comentarios, asistentes, menciones y agradecimientos.' },
  { id: 'anuncios', label: 'Anuncios', hint: 'Nuevos anuncios de News.' },
  { id: 'recordatorios', label: 'Recordatorios', hint: 'Fechas límite y los que tú programas.' },
  { id: 'resumen', label: 'Resumen de la mañana', hint: 'Cada día a las 8:30: tus tareas, vencidas y la próxima reunión.' },
]
export const prefOn = (profile, id) => profile?.notifyPrefs?.[id] !== false
