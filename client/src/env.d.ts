/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Origin of the Pisco server when the client is hosted elsewhere, for example https://pisco-api.example.com */
  readonly VITE_SERVER_URL?: string;
}
