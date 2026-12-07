import axios, {AxiosInstance} from 'axios';

/**
 * Hard ceiling on any single provider request.
 *
 * Without it a provider that accepts the connection and then stalls holds the
 * whole refresh open indefinitely: the UI shows cached data (or a spinner) and
 * the widget never updates. Every service in `src/services` must use this
 * shared instance instead of the axios default export so the bound is uniform.
 */
export const REQUEST_TIMEOUT_MS = 8000;

export const http: AxiosInstance = axios.create({
  timeout: REQUEST_TIMEOUT_MS,
});
