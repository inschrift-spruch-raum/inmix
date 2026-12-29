export class Counter {
  #count = 5

  tick(delta: number): number {
    return this.add(delta)
  }

  add(delta: number): number {
    this.#count += delta + 1
    return this.#count
  }
}
