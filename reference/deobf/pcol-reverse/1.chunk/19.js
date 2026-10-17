const i = {
  makeUserInfo: function (t, e, i, s) {
    let n = Object.create(null);
    n.userId = t;
    n.displayName = e;
    n.level = i;
    n.stickName = s;
    return n;
  },
  makeGContext: function () {
    let t = Object.create(null);
    t.nRounds = 0;
    t.inHand = 0;
    t.playerIndex = -1;
    t.ballOn = 0;
    return t;
  },
  makeSimulatorResult: function () {
    let t = Object.create(null);
    t.nKissed = 0;
    t.firstKissIndex = 0;
    t.pottedIndices = [];
    t.outOfBoundsIndices = [];
    return t;
  },
  makeRefResult: function () {
    let t = Object.create(null);
    t.score = 0;
    t.foulCode = 0;
    return t;
  }
};
module.exports = i;