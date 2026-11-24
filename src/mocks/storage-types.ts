export interface Snapshot {
  version: number;
  payload: string;
}
export interface MockStorage {
  read(): Snapshot | null | Promise<Snapshot | null>;
  save(previous: number | null, payload: string): boolean | Promise<boolean>;
}
