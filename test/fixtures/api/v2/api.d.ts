import type {Options} from './types.js'
export declare function run(options: Options): void
export declare class Client {
  timeout?: string
  send(): void
}
/** @deprecated use run */
export declare function oldFn(): void
export type Mode = 'a b'
export {Ext} from 'external-pkg'
