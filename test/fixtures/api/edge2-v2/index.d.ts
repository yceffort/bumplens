declare namespace A {
  interface Options {
    a: number
  }
}
declare namespace B {
  interface Options {
    b: string
  }
}
export declare function both(a: A.Options, b: B.Options): void
declare function f(): void
export type {f}
export * from 'external-pkg'
export declare function mod(): typeof import('./impl.js')
declare const key: 'bar'
export interface Keyed {
  [key]: string
}
