import type {Options as A} from './a.js'
import type {Options as B} from './b.js'
export declare function useA(o: A): void
export declare function useB(o: B): void
export declare function inline(o: import('./c.js').Config): void
export interface Moved {
  x: number
}
export * from 'external-wild'
