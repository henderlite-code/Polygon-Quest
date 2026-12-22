import type { ParkAttractionDef, Point } from '../types';
import { regularPolygonPoints, starPolygonPoints } from '../geometry';

export interface LevelMeta {
  id: 1 | 2 | 3 | 4;
  title: string;
  keyName: string;
  blueprintReward: string;
  shortDesc: string;
}

export const LEVELS_META: LevelMeta[] = [
  {
    id: 1,
    title: 'Polygon Detective',
    keyName: 'Key 1: Detective Key',
    blueprintReward: 'Polygon Carousel & Symmetry Ferris Wheel',
    shortDesc: 'Classify polygons, lines of symmetry & congruence.',
  },
  {
    id: 2,
    title: 'Coordinate Construction',
    keyName: 'Key 2: Navigator Key',
    blueprintReward: 'Coordinate Coaster Blueprint',
    shortDesc: 'Plot ordered pairs, side lengths & missing vertices.',
  },
  {
    id: 3,
    title: 'Area & Perimeter Showdown',
    keyName: 'Key 3: Architect Key',
    blueprintReward: 'Parallelogram Garden & Triangle Tent',
    shortDesc: 'Calculate triangle & parallelogram area and perimeter.',
  },
  {
    id: 4,
    title: 'Geometry Puzzle Wars',
    keyName: 'Key 4: Builder Key',
    blueprintReward: 'Congruence Twin Rides & Grand Star Pavilion',
    shortDesc: 'Snap tangram pieces, congruence & symmetry on dot paper.',
  },
];

// --- Shared Question Types (MCQ, True/False, Numeric Input, Multi-Select) ---
export type QuestionSpec =
  | {
      type: 'mcq';
      prompt: string;
      choices: string[];
      correctIndex: number;
    }
  | {
      type: 'true_false';
      prompt: string;
      correctAnswer: boolean;
    }
  | {
      type: 'numeric';
      prompt: string;
      correctValue: number;
      unit: string;
      placeholder?: string;
    }
  | {
      type: 'multi_select';
      prompt: string;
      options: string[];
      correctIndices: number[];
    };

// --- Level 1: Polygon Detective ---
export interface L1ClassifyStage {
  kind: 'classify';
  title: string;
  prompt: string;
  shapePoints: Point[]; // normalized around (0,0), radius ~1
  shapeColor: string;
  isRegular: boolean;
  sideLabels: string[];
  angleLabels?: string[];
  step1: QuestionSpec;
  step2: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export interface L1SymmetryStage {
  kind: 'symmetry';
  title: string;
  prompt: string;
  shapePoints: Point[];
  shapeColor: string;
  // Candidate lines through center at given angles (deg: 0 = horiz, 90 = vert, 45, 135)
  candidateAngles: number[];
  validAngles: number[];
  step2: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export interface L1CongruenceStage {
  kind: 'congruence';
  title: string;
  prompt: string;
  targetPoints: Point[];
  candidates: {
    label: string;
    points: Point[];
    rotDeg: number;
    flipX: boolean;
    scale: number;
    isCongruent: boolean;
    color: string;
  }[];
  step2: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export type Level1Stage = L1ClassifyStage | L1SymmetryStage | L1CongruenceStage;

export const LEVEL1_STAGES: Level1Stage[] = [
  {
    kind: 'classify',
    title: 'Case 1: The Striped Tent Emblem',
    prompt: 'Inspect the sides and angles of this carnival badge. What type of polygon is it?',
    shapePoints: regularPolygonPoints(6, 1, -90),
    shapeColor: '#4cc9f0',
    isRegular: true,
    sideLabels: ['6', '6', '6', '6', '6', '6'],
    step1: {
      type: 'mcq',
      prompt: 'Inspect the sides and angles of this carnival badge. What type of polygon is it?',
      choices: ['Irregular Hexagon', 'Regular Pentagon', 'Regular Hexagon', 'Regular Octagon'],
      correctIndex: 2,
    },
    step2: {
      type: 'multi_select',
      prompt: 'Select ALL properties that prove this polygon is REGULAR:',
      options: [
        'All 6 sides have the exact same length',
        'It has at least one curved edge',
        'All 6 interior angles are equal',
        'It must have fewer than 5 sides',
      ],
      correctIndices: [0, 2],
    },
    hint: 'Count the sides (6 = Hexagon). A regular polygon has ALL equal sides AND ALL equal interior angles!',
  },
  {
    kind: 'classify',
    title: 'Case 2: The Crooked Ticket Stub',
    prompt: 'Count the sides and check the side lengths. How should we classify this polygon?',
    shapePoints: [
      { x: 0, y: -1.0 },
      { x: 0.95, y: -0.3 },
      { x: 0.65, y: 0.95 },
      { x: -0.85, y: 0.85 },
      { x: -0.55, y: -0.15 },
    ],
    shapeColor: '#ff9f1c',
    isRegular: false,
    sideLabels: ['7', '8', '9', '6', '5'],
    step1: {
      type: 'mcq',
      prompt: 'Count the sides and check the side lengths. How should we classify this polygon?',
      choices: ['Regular Pentagon', 'Irregular Pentagon', 'Irregular Quadrilateral', 'Regular Hexagon'],
      correctIndex: 1,
    },
    step2: {
      type: 'true_false',
      prompt: 'True or False: Any 5-sided polygon with straight sides is automatically a REGULAR pentagon.',
      correctAnswer: false,
    },
    hint: 'Count the vertices: 5 sides means Pentagon. Since the side lengths (5, 6, 7, 8, 9) are unequal, it is NOT regular!',
  },
  {
    kind: 'classify',
    title: 'Case 3: The Midway Arrow Sign',
    prompt: 'Look at the inward-pointing corner on this 4-sided carnival dart. How do we classify it?',
    shapePoints: [
      { x: 0, y: -1.0 },
      { x: 0.92, y: 0.82 },
      { x: 0, y: 0.2 },
      { x: -0.92, y: 0.82 },
    ],
    shapeColor: '#ff5d8f',
    isRegular: false,
    sideLabels: ['7', '4', '4', '7'],
    angleLabels: ['44°', '34°', '248°', '34°'],
    step1: {
      type: 'mcq',
      prompt: 'Look at the inward-pointing corner on this 4-sided carnival dart. How do we classify it?',
      choices: ['Convex Quadrilateral', 'Regular Triangle', 'Concave Pentagon', 'Concave Quadrilateral'],
      correctIndex: 3,
    },
    step2: {
      type: 'true_false',
      prompt: 'True or False: A polygon is CONCAVE when at least one interior angle caves inward (greater than 180°).',
      correctAnswer: true,
    },
    hint: 'Count 4 sides (Quadrilateral). The bottom-center vertex bends INWARD with a 248° interior angle — that makes it Concave!',
  },
  {
    kind: 'classify',
    title: 'Case 4: The Pennant Angle Mystery',
    prompt: 'A triangle’s interior angles ALWAYS add up to 180°. Two angles are 50° and 65°.',
    shapePoints: [
      { x: 0, y: -1.0 },
      { x: 0.78, y: 0.82 },
      { x: -0.78, y: 0.82 },
    ],
    shapeColor: '#ffd166',
    isRegular: false,
    sideLabels: ['8', '6', '8'],
    angleLabels: ['50°', '65°', 'x°'],
    step1: {
      type: 'numeric',
      prompt: 'A triangle’s interior angles always add up to 180°. Two angles are 50° and 65°. Type the missing angle x:',
      correctValue: 65,
      unit: '°',
      placeholder: 'Enter angle...',
    },
    step2: {
      type: 'mcq',
      prompt: 'With angles 50°, 65°, 65° and sides 8, 8, 6, how do we classify this triangle?',
      choices: [
        'Right Scalene Triangle',
        'Acute Isosceles Triangle',
        'Equilateral Triangle',
        'Obtuse Scalene Triangle',
      ],
      correctIndex: 1,
    },
    hint: '50° + 65° = 115°. Subtract from 180° to get x = 65°! All angles are under 90° (Acute) and 2 sides are equal (Isosceles).',
  },
  {
    kind: 'symmetry',
    title: 'Case 5: Mirror Symmetry Check',
    prompt: 'Click the dashed handles around the rectangle to turn ON all true lines of symmetry, then click Check!',
    shapePoints: [
      { x: -1.15, y: -0.68 },
      { x: 1.15, y: -0.68 },
      { x: 1.15, y: 0.68 },
      { x: -1.15, y: 0.68 },
    ],
    shapeColor: '#2ec4b6',
    candidateAngles: [0, 90, 45, 135],
    validAngles: [0, 90],
    step2: {
      type: 'true_false',
      prompt: 'True or False: The diagonal lines of a non-square rectangle are lines of symmetry.',
      correctAnswer: false,
    },
    hint: 'A non-square rectangle folds evenly horizontally (0°) and vertically (90°), NOT along its diagonals!',
  },
  {
    kind: 'congruence',
    title: 'Case 6: Prove Congruence!',
    prompt: 'Which candidate pennant (A, B, C, or D) is CONGRUENT to the Target Triangle? Click it on the board!',
    targetPoints: [
      { x: -0.85, y: 0.65 },
      { x: 0.9, y: 0.65 },
      { x: -0.35, y: -0.8 },
    ],
    candidates: [
      {
        label: 'A',
        points: [
          { x: -0.85, y: 0.65 },
          { x: 0.9, y: 0.65 },
          { x: -0.35, y: -0.8 },
        ],
        rotDeg: 0,
        flipX: false,
        scale: 0.68,
        isCongruent: false,
        color: '#f77f00',
      },
      {
        label: 'B',
        points: [
          { x: -0.85, y: 0.65 },
          { x: 0.9, y: 0.65 },
          { x: -0.35, y: -0.8 },
        ],
        rotDeg: 90,
        flipX: true,
        scale: 1.0,
        isCongruent: true,
        color: '#2eb872',
      },
      {
        label: 'C',
        points: [
          { x: -0.85, y: 0.65 },
          { x: 0.85, y: 0.65 },
          { x: 0.0, y: -0.85 },
        ],
        rotDeg: 25,
        flipX: false,
        scale: 1.0,
        isCongruent: false,
        color: '#9b5de5',
      },
      {
        label: 'D',
        points: [
          { x: -0.85, y: 0.65 },
          { x: 0.9, y: 0.65 },
          { x: -0.35, y: -0.8 },
        ],
        rotDeg: 180,
        flipX: false,
        scale: 1.24,
        isCongruent: false,
        color: '#ef476f',
      },
    ],
    step2: {
      type: 'mcq',
      prompt: 'Challenge Proof: How can you prove Shape B is congruent to the Target?',
      choices: [
        'It is the same color as a carnival flag.',
        'Any two triangles are always congruent to each other.',
        'It has the exact same side lengths and angles — only rotated and reflected!',
        'It has a larger area than the target.',
      ],
      correctIndex: 2,
    },
    hint: 'Congruent shapes have the exact same size and shape, even after rotating or flipping! Look closely at B.',
    rushBonus: true,
  },
];

// --- Level 2: Coordinate Construction ---
export interface Level2Stage {
  title: string;
  prompt: string;
  gridMin: number;
  gridMax: number;
  prefilled: Point[];
  targetVertices: Point[]; // vertices player must plot (in any order)
  allPolygonVertices: Point[]; // ordered polygon perimeter for drawing
  polygonColor: string;
  followUp: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export const LEVEL2_STAGES: Level2Stage[] = [
  {
    title: 'Blueprint 1: Plot the Midway Stage',
    prompt: 'Plot all 4 ordered pairs on the coordinate plane: (-3, 2), (3, 2), (3, -2), (-3, -2).',
    gridMin: -5,
    gridMax: 5,
    prefilled: [],
    targetVertices: [
      { x: -3, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: -2 },
      { x: -3, y: -2 },
    ],
    allPolygonVertices: [
      { x: -3, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: -2 },
      { x: -3, y: -2 },
    ],
    polygonColor: '#3fa7d6',
    followUp: {
      type: 'numeric',
      prompt: 'Great plotting! Type the horizontal side length of this rectangle (from x = -3 to x = 3):',
      correctValue: 6,
      unit: 'units',
      placeholder: 'Length...',
    },
    hint: 'First number is x (left/right), second number is y (up/down). Distance from -3 to 3 is 6 units!',
  },
  {
    title: 'Blueprint 2: Find the Missing Coordinate',
    prompt: 'Three corners of a carnival ticket booth rectangle are plotted: (-2, -1), (4, -1), (4, 3). Plot the missing 4th vertex!',
    gridMin: -5,
    gridMax: 5,
    prefilled: [
      { x: -2, y: -1 },
      { x: 4, y: -1 },
      { x: 4, y: 3 },
    ],
    targetVertices: [{ x: -2, y: 3 }],
    allPolygonVertices: [
      { x: -2, y: -1 },
      { x: 4, y: -1 },
      { x: 4, y: 3 },
      { x: -2, y: 3 },
    ],
    polygonColor: '#f5b726',
    followUp: {
      type: 'mcq',
      prompt: 'Awesome! What is the vertical side length of this rectangle?',
      choices: [
        '2 units (from y = 1 to y = 3)',
        '6 units (from x = -2 to x = 4)',
        '4 units (from y = -1 up to y = 3)',
        '5 units (from y = -2 to y = 3)',
      ],
      correctIndex: 2,
    },
    hint: 'Match x = -2 with the left vertex and y = 3 with the top vertex -> (-2, 3)! Vertical distance from -1 to 3 is 4.',
    rushBonus: true,
  },
  {
    title: 'Blueprint 3: Same Vertices, New Polygon!',
    prompt: 'Now build a DIFFERENT 4-vertex polygon! Plot the Trapezoid: (-4, -2), (4, -2), (2, 2), (-2, 2).',
    gridMin: -5,
    gridMax: 5,
    prefilled: [],
    targetVertices: [
      { x: -4, y: -2 },
      { x: 4, y: -2 },
      { x: 2, y: 2 },
      { x: -2, y: 2 },
    ],
    allPolygonVertices: [
      { x: -4, y: -2 },
      { x: 4, y: -2 },
      { x: 2, y: 2 },
      { x: -2, y: 2 },
    ],
    polygonColor: '#2eb872',
    followUp: {
      type: 'numeric',
      prompt: 'Count the grid units! How long is the TOP parallel base from (-2, 2) to (2, 2)?',
      correctValue: 4,
      unit: 'units',
      placeholder: 'Top base...',
    },
    hint: 'Count grid squares horizontally between x = -2 and x = 2: that is 4 units!',
  },
  {
    title: 'Blueprint 4: Quadrant Right Triangle',
    prompt: 'Plot the 3 vertices of a Right Triangle coaster ramp: (-3, -2), (3, -2), and (-3, 4).',
    gridMin: -5,
    gridMax: 5,
    prefilled: [],
    targetVertices: [
      { x: -3, y: -2 },
      { x: 3, y: -2 },
      { x: -3, y: 4 },
    ],
    allPolygonVertices: [
      { x: -3, y: -2 },
      { x: 3, y: -2 },
      { x: -3, y: 4 },
    ],
    polygonColor: '#e94f47',
    followUp: {
      type: 'mcq',
      prompt: 'Base = 6 units and Height = 6 units! What is the Area of this Right Isosceles Triangle?',
      choices: [
        '36 square units (6 × 6)',
        '12 square units (6 + 6)',
        '24 square units (4 × 6)',
        '18 square units (½ × 6 × 6)',
      ],
      correctIndex: 3,
    },
    hint: 'Count from x = -3 to x = 3 (6 units) and y = -2 to y = 4 (6 units). Triangle Area = ½ × 6 × 6 = 18!',
  },
  {
    title: 'Blueprint 5: Complete the Parallelogram',
    prompt: 'Three vertices of a Parallelogram Pavilion are plotted: (-3, -1), (2, -1), (4, 3). Plot the missing 4th vertex!',
    gridMin: -5,
    gridMax: 5,
    prefilled: [
      { x: -3, y: -1 },
      { x: 2, y: -1 },
      { x: 4, y: 3 },
    ],
    targetVertices: [{ x: -1, y: 3 }],
    allPolygonVertices: [
      { x: -3, y: -1 },
      { x: 2, y: -1 },
      { x: 4, y: 3 },
      { x: -1, y: 3 },
    ],
    polygonColor: '#9b5de5',
    followUp: {
      type: 'true_false',
      prompt: 'True or False: Both the top and bottom parallel bases of this parallelogram are 5 units long.',
      correctAnswer: true,
    },
    hint: 'The bottom side goes 5 units right from (-3, -1) to (2, -1). Move 5 units left from (4, 3) to reach (-1, 3)!',
    rushBonus: true,
  },
];

// --- Level 3: Area, Perimeter & Angle Sums ---
export interface Level3Stage {
  title: string;
  prompt: string;
  figureType: 'triangle' | 'parallelogram' | 'garden_triangle' | 'compare_rectangles' | 'angle_sum';
  base: number;
  height: number;
  sideA: number;
  sideB: number;
  unit: string;
  anglePolygon?: Point[];
  angleLabels?: string[];
  angleColor?: string;
  step1: QuestionSpec;
  step2: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export const LEVEL3_STAGES: Level3Stage[] = [
  {
    title: 'Architect 1: Triangle Tent Banner',
    prompt: 'We need fabric for a triangular carnival banner! Look at the dashed perpendicular height line.',
    figureType: 'triangle',
    base: 10,
    height: 6,
    sideA: 7,
    sideB: 8,
    unit: 'm',
    step1: {
      type: 'mcq',
      prompt: 'Step 1: What are the BASE and perpendicular HEIGHT of this triangle?',
      choices: [
        'Base = 10 m, Height = 8 m',
        'Base = 10 m, Height = 6 m',
        'Base = 7 m, Height = 6 m',
        'Base = 8 m, Height = 7 m',
      ],
      correctIndex: 1,
    },
    step2: {
      type: 'numeric',
      prompt: 'Step 2: Calculate the Area using A = ½ × base × height:',
      correctValue: 30,
      unit: 'm²',
      placeholder: 'Area...',
    },
    hint: 'Triangle Area = ½ × base × height = ½ × 10 × 6 = 30 m². Height is always perpendicular (90°) to the base!',
  },
  {
    title: 'Architect 2: Parallelogram Plaza',
    prompt: 'Design the tilted Parallelogram Plaza! Don’t confuse the slanted side (6 m) with the perpendicular height (5 m).',
    figureType: 'parallelogram',
    base: 9,
    height: 5,
    sideA: 6,
    sideB: 6,
    unit: 'm',
    step1: {
      type: 'numeric',
      prompt: 'Step 1: How much flooring covers the inside? (Parallelogram Area = base × height)',
      correctValue: 45,
      unit: 'm²',
      placeholder: 'Area...',
    },
    step2: {
      type: 'mcq',
      prompt: 'Step 2: How many meters of carnival fencing go around the outside? (Perimeter)',
      choices: [
        '28 m (9 + 5 + 9 + 5)',
        '45 m (9 × 5)',
        '30 m (9 + 6 + 9 + 6)',
        '54 m (9 × 6)',
      ],
      correctIndex: 2,
    },
    hint: 'Area uses base × perpendicular height (9 × 5 = 45). Perimeter adds the 4 outer sides (9 + 6 + 9 + 6 = 30)!',
    rushBonus: true,
  },
  {
    title: 'Architect 3: Carnival Flower Garden',
    prompt: 'A real-world triangular garden has base 8 ft, perpendicular height 5 ft, and outer edges 8 ft, 6 ft, and 7 ft.',
    figureType: 'garden_triangle',
    base: 8,
    height: 5,
    sideA: 6,
    sideB: 7,
    unit: 'ft',
    step1: {
      type: 'numeric',
      prompt: 'Step 1: How many feet of wooden edging go around the garden? (Perimeter)',
      correctValue: 21,
      unit: 'ft',
      placeholder: 'Perimeter...',
    },
    step2: {
      type: 'numeric',
      prompt: 'Step 2: How many square feet of garden soil cover the inside? (Area = ½ × b × h)',
      correctValue: 20,
      unit: 'ft²',
      placeholder: 'Area...',
    },
    hint: 'Edging around the outside = Perimeter (8 + 6 + 7 = 21 ft). Soil inside = Area (½ × 8 × 5 = 20 ft²)!',
  },
  {
    title: 'Architect 4: Same Area, Different Perimeter?',
    prompt: 'Compare Plaza A (4 × 6) and Plaza B (3 × 8). Both have an Area of 24 sq units!',
    figureType: 'compare_rectangles',
    base: 6,
    height: 4,
    sideA: 8,
    sideB: 3,
    unit: 'ft',
    step1: {
      type: 'mcq',
      prompt: 'Compare their perimeters! What are the perimeters of Plaza A (4×6) and Plaza B (3×8)?',
      choices: [
        'Both have a perimeter of 24 ft (Same!)',
        'Plaza A = 10 ft, Plaza B = 11 ft',
        'Plaza A = 22 ft, Plaza B = 20 ft',
        'Plaza A = 20 ft, Plaza B = 22 ft (Different!)',
      ],
      correctIndex: 3,
    },
    step2: {
      type: 'true_false',
      prompt: 'True or False: Two shapes with the exact same area can have DIFFERENT perimeters.',
      correctAnswer: true,
    },
    hint: 'Plaza A perimeter = 4+6+4+6 = 20 ft. Plaza B perimeter = 3+8+3+8 = 22 ft. Same area (24), different perimeters!',
  },
  {
    title: 'Architect 5: Quadrilateral Angle Sum',
    prompt: 'A 4-sided Carnival Stage has three known interior angles: 110°, 95°, and 85°. Find the missing angle x°!',
    figureType: 'angle_sum',
    base: 0,
    height: 0,
    sideA: 0,
    sideB: 0,
    unit: '°',
    anglePolygon: [
      { x: -0.95, y: -0.68 },
      { x: 0.78, y: -0.82 },
      { x: 1.05, y: 0.65 },
      { x: -0.75, y: 0.78 },
    ],
    angleLabels: ['110°', '95°', '85°', 'x°'],
    angleColor: '#ff9f1c',
    step1: {
      type: 'mcq',
      prompt: 'Step 1: What is the TOTAL interior angle sum of ANY quadrilateral (4 sides)?',
      choices: [
        '180° (same as a triangle)',
        '360° (2 triangles × 180°)',
        '540° (3 triangles × 180°)',
        '270° (3 right angles)',
      ],
      correctIndex: 1,
    },
    step2: {
      type: 'numeric',
      prompt: 'Step 2: Solve for the missing angle x° (110° + 95° + 85° + x° = 360°):',
      correctValue: 70,
      unit: '°',
      placeholder: 'Angle x...',
    },
    hint: 'Any quadrilateral splits into 2 triangles = 360°. Add 110 + 95 + 85 = 290, then 360 − 290 = 70°!',
  },
  {
    title: 'Architect 6: Pentagon Roof Angles',
    prompt: 'The Big-Top Pentagon Pavilion has 5 EQUAL interior angles! Use (n − 2) × 180° to engineer the roof.',
    figureType: 'angle_sum',
    base: 0,
    height: 0,
    sideA: 0,
    sideB: 0,
    unit: '°',
    anglePolygon: regularPolygonPoints(5, 1, -90),
    angleLabels: ['a°', 'a°', 'a°', 'a°', 'a°'],
    angleColor: '#9b5de5',
    step1: {
      type: 'mcq',
      prompt: 'Step 1: What is the TOTAL interior angle sum of a Pentagon (5 sides)?',
      choices: [
        '360° (4 × 90°)',
        '720° (4 × 180°)',
        '540° ((5 − 2) × 180°)',
        '450° (5 × 90°)',
      ],
      correctIndex: 2,
    },
    step2: {
      type: 'numeric',
      prompt: 'Step 2: Since all 5 angles are equal, type the measure of EACH angle a°:',
      correctValue: 108,
      unit: '°',
      placeholder: 'Each angle...',
    },
    hint: 'A pentagon splits into 3 triangles: 3 × 180° = 540°. Divide 540° by 5 equal angles to get 108°!',
    rushBonus: true,
  },
];

// --- Level 4: Geometry Puzzle Wars (Tangram Dot Paper) ---
export interface TangramPieceDef {
  id: string;
  label: string;
  shapeName: string;
  color: string;
  // Local vertices in grid units (1 unit = dot spacing)
  vertices: Point[];
  startX: number;
  startY: number;
  startRot: number;
  targetX: number;
  targetY: number;
  // Valid target rotations (deg mod 360)
  validRots: number[];
  congruentGroup: string;
}

export interface Level4Stage {
  title: string;
  prompt: string;
  targetOutline: Point[]; // in dot-grid coords
  pieces: TangramPieceDef[];
  followUp: QuestionSpec;
  hint: string;
  rushBonus?: boolean;
}

export const LEVEL4_STAGES: Level4Stage[] = [
  {
    title: 'Puzzle 1: Build the Carnival Pavilion',
    prompt: 'Drag & snap all 3 polygon pieces into the dotted Pavilion silhouette! (Click/Space to grab, Q/Shift or Rotate button to turn.)',
    // Target: House/Pentagon silhouette centered around (4, 3) on an 8x6 dot grid
    targetOutline: [
      { x: 3, y: 4 },
      { x: 5, y: 4 },
      { x: 5, y: 2 },
      { x: 4, y: 1 },
      { x: 3, y: 2 },
    ],
    pieces: [
      {
        id: 'sq1',
        label: 'Square',
        shapeName: 'Square',
        color: '#f5b726',
        vertices: [
          { x: -1, y: -1 },
          { x: 1, y: -1 },
          { x: 1, y: 1 },
          { x: -1, y: 1 },
        ],
        startX: 1.5,
        startY: 3.5,
        startRot: 0,
        targetX: 4,
        targetY: 3,
        validRots: [0, 90, 180, 270],
        congruentGroup: 'sq',
      },
      {
        id: 'triL',
        label: 'Tri A',
        shapeName: 'Right Triangle',
        color: '#e94f47',
        vertices: [
          { x: 0, y: 0 },
          { x: -1, y: 0 },
          { x: 0, y: -1 },
        ],
        startX: 1.8,
        startY: 1.5,
        startRot: 90,
        targetX: 4,
        targetY: 2,
        validRots: [0],
        congruentGroup: 'rt_tri',
      },
      {
        id: 'triR',
        label: 'Tri B',
        shapeName: 'Right Triangle',
        color: '#2ec4b6',
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: -1 },
        ],
        startX: 6.4,
        startY: 2.2,
        startRot: 270,
        targetX: 4,
        targetY: 2,
        validRots: [0],
        congruentGroup: 'rt_tri',
      },
    ],
    followUp: {
      type: 'multi_select',
      prompt: 'You built the Pavilion! Select ALL true statements about your finished shape:',
      options: [
        'All 3 pieces are congruent to each other',
        'Tri A and Tri B are congruent right triangles',
        'The finished Pavilion has a vertical line of symmetry',
        'The Square is congruent to Tri A',
      ],
      correctIndices: [1, 2],
    },
    hint: 'Place the golden Square at the bottom center (4,3), then rotate Tri A and Tri B to form the roof peak at (4,1)!',
  },
  {
    title: 'Puzzle 2: Same Pieces, Brand-New Figure!',
    prompt: 'Challenge: Use the EXACT SAME 3 pieces (Square + 2 Congruent Triangles) to build a wide Trapezoid Banner!',
    targetOutline: [
      { x: 2, y: 4 },
      { x: 6, y: 4 },
      { x: 5, y: 2 },
      { x: 3, y: 2 },
    ],
    pieces: [
      {
        id: 'sq2',
        label: 'Square',
        shapeName: 'Square',
        color: '#f5b726',
        vertices: [
          { x: -1, y: -1 },
          { x: 1, y: -1 },
          { x: 1, y: 1 },
          { x: -1, y: 1 },
        ],
        startX: 1.5,
        startY: 1.8,
        startRot: 0,
        targetX: 4,
        targetY: 3,
        validRots: [0, 90, 180, 270],
        congruentGroup: 'sq',
      },
      {
        id: 'triL2',
        label: 'Tri A',
        shapeName: 'Right Triangle',
        color: '#e94f47',
        vertices: [
          { x: 0, y: 0 },
          { x: -1, y: 0 },
          { x: 0, y: -2 },
        ],
        startX: 6.8,
        startY: 2.3,
        startRot: 90,
        targetX: 3,
        targetY: 4,
        validRots: [0],
        congruentGroup: 'rt_tri2',
      },
      {
        id: 'triR2',
        label: 'Tri B',
        shapeName: 'Right Triangle',
        color: '#2ec4b6',
        vertices: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: -2 },
        ],
        startX: 6.2,
        startY: 4.8,
        startRot: 180,
        targetX: 5,
        targetY: 4,
        validRots: [0],
        congruentGroup: 'rt_tri2',
      },
    ],
    followUp: {
      type: 'mcq',
      prompt: 'Amazing! You built BOTH a Pentagon Pavilion and a Trapezoid Banner from the same 3 pieces. What stays the same between both figures?',
      choices: [
        'They must have the exact same number of sides.',
        'Their total AREA is identical because they are built from the exact same non-overlapping pieces!',
        'Neither shape can have symmetry.',
        'Their perimeters must always be zero.',
      ],
      correctIndex: 1,
    },
    hint: 'Put the Square in the middle (4,3), Tri A on the left edge at (3,4), and Tri B on the right edge at (5,4)!',
    rushBonus: true,
  },
];

// --- Carnival Park Builder Attractions (Starter + Keys 1–4) ---
export const PARK_ATTRACTIONS: ParkAttractionDef[] = [
  {
    id: 'bumper_pavilion',
    name: 'Bumper Car Pavilion',
    category: 'rectangle',
    color: '#ff7b54',
    stroke: '#8c3116',
    symmetric: true,
    vertices: [
      { x: -1.15, y: -0.72 },
      { x: 1.15, y: -0.72 },
      { x: 1.15, y: 0.72 },
      { x: -1.15, y: 0.72 },
    ],
    badge: 'Starter • Rectangle',
  },
  {
    id: 'poly_carousel',
    name: 'Polygon Carousel',
    category: 'hexagon',
    color: '#f5b726',
    stroke: '#8a5d04',
    symmetric: true,
    vertices: regularPolygonPoints(6, 1.05, 0),
    badge: 'Hexagon • Sym',
    unlockedByKey: 1,
  },
  {
    id: 'ferris_wheel',
    name: 'Symmetry Ferris Wheel',
    category: 'octagon',
    color: '#3fa7d6',
    stroke: '#165370',
    symmetric: true,
    vertices: regularPolygonPoints(8, 1.08, 22.5),
    badge: 'Octagon • Sym',
    unlockedByKey: 1,
  },
  {
    id: 'coord_coaster',
    name: 'Coordinate Coaster',
    category: 'triangle',
    color: '#e94f47',
    stroke: '#7c1a15',
    symmetric: true,
    vertices: [
      { x: 0, y: -1.12 },
      { x: 1.25, y: 0.88 },
      { x: -1.25, y: 0.88 },
    ],
    badge: 'Triangle • Coaster',
    unlockedByKey: 2,
  },
  {
    id: 'para_garden',
    name: 'Parallelogram Garden',
    category: 'parallelogram',
    color: '#2eb872',
    stroke: '#125c35',
    symmetric: false,
    vertices: [
      { x: -0.9, y: -0.78 },
      { x: 1.3, y: -0.78 },
      { x: 0.9, y: 0.78 },
      { x: -1.3, y: 0.78 },
    ],
    badge: 'Parallelogram',
    unlockedByKey: 3,
  },
  {
    id: 'triangle_tent',
    name: 'Triangle Tent',
    category: 'triangle',
    color: '#ff5d8f',
    stroke: '#8f1b43',
    symmetric: true,
    vertices: [
      { x: 0, y: -1.08 },
      { x: 1.1, y: 0.85 },
      { x: -1.1, y: 0.85 },
    ],
    badge: 'Triangle • Sym',
    unlockedByKey: 3,
  },
  {
    id: 'twin_rides',
    name: 'Congruence Twin Rides',
    category: 'pentagon',
    color: '#9b5de5',
    stroke: '#4b1f82',
    symmetric: true,
    vertices: regularPolygonPoints(5, 1.06, -90),
    badge: 'Pentagon • Sym',
    unlockedByKey: 4,
  },
  {
    id: 'star_pavilion',
    name: 'Grand Star Pavilion',
    category: 'star',
    color: '#ffd166',
    stroke: '#9a6700',
    symmetric: true,
    vertices: starPolygonPoints(5, 1.18, 0.56, -90),
    badge: 'Star • Sym',
    unlockedByKey: 4,
  },
];

// --- Purchasable Carnival Park Extras (bought with Tickets) ---
export const PARK_EXTRAS: ParkAttractionDef[] = [
  {
    id: 'extra_popcorn',
    name: 'Popcorn Stall',
    shortLabel: 'Popcorn',
    category: 'extra',
    color: '#ff6b6b',
    stroke: '#8c1d23',
    symmetric: false,
    vertices: [
      { x: -0.78, y: -0.68 },
      { x: 0.78, y: -0.68 },
      { x: 0.78, y: 0.68 },
      { x: -0.78, y: 0.68 },
    ],
    badge: 'Extra • Stall',
    isExtra: true,
    cost: 25,
    icon: '🍿',
  },
  {
    id: 'extra_cotton_candy',
    name: 'Cotton Candy Cart',
    shortLabel: 'Cotton Candy',
    category: 'extra',
    color: '#ff8fab',
    stroke: '#94214b',
    symmetric: false,
    vertices: regularPolygonPoints(6, 0.84, 0),
    badge: 'Extra • Cart',
    isExtra: true,
    cost: 30,
    icon: '🍭',
  },
  {
    id: 'extra_balloon_arch',
    name: 'Balloon Arch',
    shortLabel: 'Balloons',
    category: 'extra',
    color: '#4cc9f0',
    stroke: '#165370',
    symmetric: false,
    vertices: [
      { x: -0.96, y: -0.58 },
      { x: 0.96, y: -0.58 },
      { x: 0.96, y: 0.58 },
      { x: -0.96, y: 0.58 },
    ],
    badge: 'Extra • Arch',
    isExtra: true,
    cost: 35,
    icon: '🎈',
  },
  {
    id: 'extra_pennant_banner',
    name: 'Pennant Banner',
    shortLabel: 'Pennants',
    category: 'extra',
    color: '#ffe066',
    stroke: '#8a5d04',
    symmetric: false,
    vertices: [
      { x: -0.98, y: -0.46 },
      { x: 0.98, y: -0.46 },
      { x: 0.98, y: 0.46 },
      { x: -0.98, y: 0.46 },
    ],
    badge: 'Extra • Decor',
    isExtra: true,
    cost: 20,
    icon: '🚩',
  },
  {
    id: 'extra_lamp_post',
    name: 'Glowing Lamp Post',
    shortLabel: 'Lamp Post',
    category: 'extra',
    color: '#ffd166',
    stroke: '#7a5200',
    symmetric: false,
    vertices: regularPolygonPoints(8, 0.72, 22.5),
    badge: 'Extra • Light',
    isExtra: true,
    cost: 25,
    icon: '💡',
  },
  {
    id: 'extra_fountain',
    name: 'Geometry Fountain',
    shortLabel: 'Fountain',
    category: 'extra',
    color: '#38b6ff',
    stroke: '#124e78',
    symmetric: false,
    vertices: regularPolygonPoints(8, 0.92, 22.5),
    badge: 'Extra • Plaza',
    isExtra: true,
    cost: 45,
    icon: '⛲',
  },
  {
    id: 'extra_topiary',
    name: 'Topiary Trees',
    shortLabel: 'Topiary',
    category: 'extra',
    color: '#2eb872',
    stroke: '#125c35',
    symmetric: false,
    vertices: [
      { x: -0.76, y: -0.68 },
      { x: 0.76, y: -0.68 },
      { x: 0.76, y: 0.68 },
      { x: -0.76, y: 0.68 },
    ],
    badge: 'Extra • Garden',
    isExtra: true,
    cost: 20,
    icon: '🌳',
  },
  {
    id: 'extra_ticket_booth',
    name: 'Ticket Booth',
    shortLabel: 'Ticket Booth',
    category: 'extra',
    color: '#f77f00',
    stroke: '#8a3d00',
    symmetric: false,
    vertices: [
      { x: 0, y: -0.84 },
      { x: 0.76, y: -0.34 },
      { x: 0.76, y: 0.72 },
      { x: -0.76, y: 0.72 },
      { x: -0.76, y: -0.34 },
    ],
    badge: 'Extra • Booth',
    isExtra: true,
    cost: 40,
    icon: '🎟️',
  },
];

export const ALL_PARK_ITEMS: ParkAttractionDef[] = [...PARK_ATTRACTIONS, ...PARK_EXTRAS];
