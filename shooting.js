// Court-space distances. Smooth interpolation avoids accuracy cliffs at range boundaries.
const RANGE_CURVE = [[0, 0.88], [35, 0.85], [60, 0.78], [100, 0.68], [150, 0.59], [202, 0.46], [230, 0.42], [300, 0.29], [400, 0.17], [500, 0.09], [850, 0.025]];
export const SWEET_SPOT = Object.freeze([0.67, 0.84]);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function rangeAccuracy(distance) {
  for (let index = 1; index < RANGE_CURVE.length; index++) {
    const [end, high] = RANGE_CURVE[index];
    if (distance <= end) {
      const [start, low] = RANGE_CURVE[index - 1];
      return low + (high - low) * (distance - start) / (end - start);
    }
  }
  return RANGE_CURVE.at(-1)[1];
}

/** The same probability powers the meter and the single random roll at release. */
export function getShotProfile({ shooter, defenders = [], rim, charge = 0.755, difficulty = 'rookie' }) {
  const rimX = rim.x - shooter.x;
  const rimY = rim.y - shooter.y;
  const distance = Math.hypot(rimX, rimY);
  const directionBlend = clamp((distance - 35) / 70, 0, 1);
  let nearestDefender = Infinity;
  const pressures = defenders.map(defender => {
    const dx = defender.x - shooter.x;
    const dy = defender.y - shooter.y;
    const separation = Math.hypot(dx, dy);
    nearestDefender = Math.min(nearestDefender, separation);
    const proximity = clamp((90 - separation) / 72, 0, 1);
    const alignment = distance && separation ? (dx * rimX + dy * rimY) / (distance * separation) : 1;
    const direction = 0.3 + 0.7 * clamp(alignment, 0, 1);
    // Around the rim, a defender on either side can challenge a finish.
    return proximity * (1 - directionBlend + directionBlend * direction);
  }).sort((a, b) => b - a);
  const contest = clamp((pressures[0] || 0) + (pressures[1] || 0) * 0.18, 0, 1);
  const skill = (clamp(Number(shooter.shooting) || 3, 1, 5) - 3) * 0.04;
  const difficultyBonus = difficulty === 'rookie' ? 0.04 : difficulty === 'allstar' ? -0.045 : 0;
  const timing = clamp(charge, 0, 1);
  const timingFactor = 0.16 + 0.84 * Math.exp(-Math.pow((timing - 0.755) / 0.22, 2));
  const chance = clamp((rangeAccuracy(distance) + skill + difficultyBonus) * (1 - contest * 0.55) * timingFactor, 0.02, 0.94);
  const perfect = timing >= SWEET_SPOT[0] && timing <= SWEET_SPOT[1];
  const quality = contest >= 0.7 ? 'SMOTHERED' : contest >= 0.25 ? 'CONTESTED' : 'OPEN';
  const timingLabel = perfect ? 'GOOD RELEASE' : timing < SWEET_SPOT[0] ? 'EARLY RELEASE' : 'LATE RELEASE';
  return {
    chance, contest, distance, perfect, quality, timingLabel,
    points: distance > 202 ? 3 : 2,
    dunk: distance < 51 && nearestDefender > 40 && perfect,
    missMessage: !perfect ? timing < SWEET_SPOT[0] ? 'EARLY · HOLD A LITTLE LONGER' : 'LATE · RELEASE A LITTLE SOONER'
      : contest >= 0.7 ? 'SMOTHERED · PASS OR CREATE SPACE'
      : contest >= 0.25 ? 'CONTESTED · WORK FOR AN OPEN LOOK'
      : distance > 280 ? 'TOUGH RANGE · GET A LITTLE CLOSER'
      : 'GOOD LOOK · DIDN’T FALL. KEEP SHOOTING.',
  };
}
