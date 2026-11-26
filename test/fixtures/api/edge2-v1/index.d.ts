declare namespace A {
  interface Options {
    a: string
  }
}
declare namespace B {
  interface Options {
    b: string
  }
}
export declare function both(a: A.Options, b: B.Options): void
declare function f(): void
export {f}
export interface Moved {
  x: number
}
export declare function mod(): typeof import('./impl.js')
declare const key: 'foo'
export interface Keyed {
  [key]: string
}
