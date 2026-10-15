/** User info descriptor (bundle makeUserInfo shape). */
export interface UserInfo {
  userId: number;
  displayName: string;
  level?: number;
  stickName?: string;
  [key: string]: unknown;
}

/** Player scoring record (bundle 6552-6587). */
export class Player {
  static PLAYER_TYPE_USER = 0;
  static PLAYER_TYPE_AI = 1;
  static PLAYER_TYPE_REMOTE = 2;

  pts = 0;
  penalty = 0;
  shootingCount = 0;
  scoreCount = 0;

  private _userInfo: UserInfo | null;
  private readonly _userId: number;
  private readonly _type: number;
  private _brk = 0;
  private _maxBrk = 0;

  constructor(userInfo: UserInfo, type: number) {
    this._userInfo = userInfo;
    this._userId = userInfo.userId;
    this._type = type;
  }

  get id(): number {
    return this._userId;
  }

  get type(): number {
    return this._type;
  }

  get displayName(): string {
    return this._userInfo!.displayName;
  }

  get maxbrk(): number {
    return this._maxBrk;
  }

  get brk(): number {
    return this._brk;
  }

  set brk(v: number) {
    this._brk = v;
    if (this._maxBrk < v) this._maxBrk = v;
  }

  get accuracy(): number {
    return this.shootingCount === 0 ? 0 : this.scoreCount / this.shootingCount;
  }

  clearScores(): void {
    this.pts = 0;
    this.penalty = 0;
    this._brk = 0;
    this._maxBrk = 0;
    this.shootingCount = 0;
    this.scoreCount = 0;
  }

  getInfoData(key: string): unknown {
    return this._userInfo![key];
  }

  dispose(): void {
    this._userInfo = null;
  }
}
