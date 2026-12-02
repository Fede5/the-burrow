const messages = {
  rooms: 'No se pudieron revisar los cuartos. Revisá la conexión de la casa.',
  browse: 'No se pudieron cargar los favoritos y las playlists guardadas. Probá de nuevo en un rato.',
  queue: 'No se pudo ver lo que sigue. Revisá la conexión de la casa.',
  search: 'La búsqueda en Spotify no pudo terminar. Probá de nuevo en un rato.',
  collection: 'No se pudieron cargar las canciones de esta colección. Probá de nuevo en un rato.',
  command: 'La música no pudo terminar ese comando del parlante. Revisá los cuartos antes de probar de nuevo.',
  heart: 'No se pudo guardar tu favorito. Probá de nuevo en un rato.',
  target: 'No se pudo elegir ese cuarto. Revisá la conexión de la casa.',
  keeper: 'No se pudieron cargar ni guardar los parlantes de la casa. Probá de nuevo en un rato.',
};
/** Only the Music API boundary constructs these after applying its response policy. */
export class MusicRequestError extends Error {}
export function musicFailure(context: keyof typeof messages, error?: unknown) {
  return error instanceof MusicRequestError ? error.message : messages[context];
}
