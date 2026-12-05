/** prev/curr buffers for render interpolation (TDD §5.3). */
export class Interp {
  px = 0;
  py = 0;
  pz = 0;
  cx = 0;
  cy = 0;
  cz = 0;
  private init = false;

  push(x: number, y: number, z: number): void {
    if (!this.init) {
      this.px = this.cx = x;
      this.py = this.cy = y;
      this.pz = this.cz = z;
      this.init = true;
      return;
    }
    this.px = this.cx;
    this.py = this.cy;
    this.pz = this.cz;
    this.cx = x;
    this.cy = y;
    this.cz = z;
  }

  snap(x: number, y: number, z: number): void {
    this.px = this.cx = x;
    this.py = this.cy = y;
    this.pz = this.cz = z;
    this.init = true;
  }

  x(a: number) {
    return this.px + (this.cx - this.px) * a;
  }
  y(a: number) {
    return this.py + (this.cy - this.py) * a;
  }
  z(a: number) {
    return this.pz + (this.cz - this.pz) * a;
  }
}
