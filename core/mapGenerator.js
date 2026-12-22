// Headless terrain generation adapted from map_gen_v61.js. One configuration per map.
import { DIRS, key, offsetToAxial } from './hex.js';

export function getMap(random) {
    let configForm, maxWeight, averageWeight;
    const
        modifiers = [
            0,
            0.1, 0.1, 0.1,
            0.25, 0.25, 0.25, 0.25, 0.25,
            0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
            0.75, 0.75, 0.75, 0.75, 0.75,
            1, 1, 1, 1,
            1.5, 1.5,
            3
        ],
        createColor = (red_p, green_p, blue_p) => {
            return {
                red : red_p,
                green : green_p,
                blue : blue_p,
            }
        },
        ERROR_HEX_TYPE = {
            name : "ERROR",
            color : createColor(255,0,255)
        },
        WEIGHT = {NORMAL : 0, NEAR_FIRE : 1, ON_FIRE : 2, DIVISOR : 1000},
        CAP_ZONE = {ABSENT:"-1", CENTRAL_CIRCLE:"0", THREE_CIRCLES:"1", THREE_LINES:"2"},
        CONFIG = {
            WEIGHT_MODIFIER_MAX : 10,
            NON_STANDARD_BASIC_TYPE_PROBABILITY : 0.25,
            ENVIRONMENTAL_OBJECTS : {
                weight : 20,
                appearance : ["🅛","🅜","🅗","🅐"],
                weightModifier: [0.9, 1.4, 2.4, 4.4],
                GEN_TYPES : {
                    RANDOM : 0,
                    SPOT : 1,
                    LINE : 2,
                    HEX : 3
                }
            },
            MAP : {
                GRID : {
                    PROBABILITY : 0.15
                },
                SPOT : {
                    PROBABILITY : 0.4,
                    MAX_AMOUNT : 2
                },
                RIVER : {
                    DIRECTION_CHANGE_PROBABILITY : 0.33
                },
                BIOM : {
                    PROBABILITY : 0.295,
                    SHARP_EDGES_CHANCE : 0.5,
                    SHARP_EDGES_VALUE : random(),
                    get SHARP_EDGES() { return this.SHARP_EDGES_VALUE <= this.SHARP_EDGES_CHANCE }
                },
                FORMATION : {
                    PROBABILITY : 0.5,
                    DIRECTION_CHANGE_PROBABILITY : 0.39,
                    HEX_TYPE_CHANGE_PROBABILITY : 0.15,
                    NO_HEXTYPE_PROBABILITY : 0.33
                },
                BLOCKING_LINE : {
                    DIRECTION_CHANGE_PROBABILITY: 0.25,
                },
                BORDER_WIDTH : 35,
                FONT : "Noto, Arial Unicode MS",
                DIRECTIONS: {
                    "E" : "W",
                    "W" : "E",
                    "NE" : "SW",
                    "NW" : "SE",
                    "SE" : "NW",
                    "SW" : "NE"
                }
            },
            ENVIRONMENTAL_EFFECTS : {
                BURNING : {
                    APPEARANCE : "🔥",
                    TILE : {
                        FLAT : [1, 1, 1],
                        BOULDERS : [1, 1, 2],
                        WOOD : [3, 250, 800],
                        WOOD_ON_BOULDER : [3, 250, 800],
                        BUILDING : [1, 5, 10],
                        CLIFF : [0, 0, 0],
                        SHALLOW_WATER : [0, 0, 0],
                        DEEP_WATER : [0, 0, 0],
                        LAVA : [0, 0, 0],
                        DEBRIS : [1, 2, 4],
                        WOOD_ON_DEBRIS : [3, 250, 800],
                        DEBRIS_IN_WATER : [0, 0, 0]
                    }
                },
                SMOKE_OR_STEAM : {
                    APPEARANCE : "💨", // 🌫
                    TILE : {
                        FLAT : [0, 75, 150],
                        WOOD : [0, 75, 215],
                        WOOD_ON_BOULDER : [0, 75, 215],
                        BOULDERS : [0, 25, 150],
                        BUILDING : [0, 0, 90],
                        CLIFF : [0, 0, 0],
                        SHALLOW_WATER : [3, 15, 165],
                        DEEP_WATER : [3, 15, 140],
                        LAVA : [215, 75, 75],
                        DEBRIS : [10, 20, 40],
                        WOOD_ON_DEBRIS : [0, 75, 215],
                        DEBRIS_IN_WATER : [3, 15, 165]
                    }
                }
            },
            HEX : {
                MAX_OF_TYPE_RATIO : 0.33,
                TYPES : {
                    FLAT : {
                        name : "FLAT",
                        prefabName : "flat",
                        color : createColor(220,215,175)
                    },
                    WOOD : {
                        name : "WOOD",
                        prefabName : "wood",
                        color : createColor(65,115,50),
                        text : "𐤥" // 🏞🌳𐤥ᚫ
                    },
                    BOULDERS : {
                        name : "BOULDERS",
                        prefabName : "boulder",
                        color : createColor(170,170,170),
                        text : "꠪" // ꠪⁛ⵘ🪨
                    },
                    WOOD_ON_BOULDER : {
                        name : "WOOD_ON_BOULDER",
                        prefabName : "woodOnBoulder",
                        color : createColor(190,190,190),
                        text : "🪨🌳"
                    },
                    BUILDING : {
                        name : "BUILDING",
                        prefabName : "building",
                        color : createColor(150,150,150),
                        text : "🏢" // 🏢
                    },
                    CLIFF : {
                        name : "CLIFF",
                        prefabName : "cliff",
                        color : createColor(0,0,0)
                    },
                    SHALLOW_WATER : {
                        name : "SHALLOW_WATER",
                        prefabName : "shallowWater",
                        color : createColor(135,190,255),
                        text : "⋍"
                    },
                    DEEP_WATER : {
                        name : "DEEP_WATER",
                        prefabName : "deepWater",
                        color : createColor(50,50,180),
                        text : "≋"
                    },
                    LAVA : {
                        name : "LAVA",
                        prefabName : "lava",
                        color : createColor(235,45,45),
                        text: "⦚⦚⦚"
                    },
                    DEBRIS : {
                        name : "DEBRIS",
                        prefabName : "debris",
                        color : createColor(180,175,135),
                        text: "∴"
                    },
                    WOOD_ON_DEBRIS : {
                        name : "WOOD_ON_DEBRIS",
                        prefabName : "woodOnDebris",
                        color : createColor(125,140,95),
                        text: "∴🌳"
                    },
                    DEBRIS_IN_WATER : {
                        name : "DEBRIS_IN_WATER",
                        prefabName : "debrisInWater",
                        color : createColor(135,190,255),
                        text: "∴⋍"
                    },
                    FACTORY : {
                        name : "FACTORY",
                        prefabName : "factory",
                        color : createColor(180,180,180),
                        text : "🏭" // 🏗🏭
                    },
                    MUD : {
                        name : "MUD",
                        prefabName : "mud",
                        color : createColor(70,50,40),
                        text : "𓐈" // 〰﹏﹍𓐈
                    }
                },
                BORDER_WIDTH : 2
            }
        },
        Map = {
            /**
             * Creates an object with a type of a biom and coordinate of its center on a map.
             * @param btype is type of a biom, if not specified then randomly generated.
             * @returns {{type: *|{name: string, prefabName: string, color: {red: *, green: *, blue: *}}, x: number, y: number}}
             */
            createBiomData : btype => {
                return {
                    type : (btype ? btype : Map.chooseBasicType()),
                    x : Math.floor(Controller.getRandomBetween(-3, CONFIG.MAP.WIDTH + 2)),
                    y : Math.floor(Controller.getRandomBetween(-3, CONFIG.MAP.HEIGHT + 2))
                }
            },
            /**
             * Collects neighbours of the <code>hex</code> from the <code>map</code>
             * or create empty ones if they are not in the <code>map</code> and returns them as array.
             */
            getHypotheticalNeighbours : (map, hex) => {
                const result = [];
                const shift = hex.y % 2;
                const offsets = [
                    [-1, 0, "W"], [1, 0, "E"],
                    [shift - 1, -1, "NW"], [shift, -1, "NE"],
                    [shift - 1, 1, "SW"], [shift, 1, "SE"]
                ];
                for (const [dx, dy, dir] of offsets) {
                    const x = hex.x + dx, y = hex.y + dy;
                    if (x < CONFIG.MAP.LEFT_BORDER || x > CONFIG.MAP.RIGHT_BORDER ||
                        y < CONFIG.MAP.TOP_BORDER || y > CONFIG.MAP.BOTTOM_BORDER) continue;
                    // Polyline layers contain terrain types or flags, not hex objects.
                    const entry = map[x]?.[y];
                    result.push({ x, y, dir, type: entry?.name ? entry : undefined });
                }
                return result;
            },
            getNeighbours : (map, hex) => {
                const result = [];
                if (!!map[hex.y]) {
                    // check neigbour left
                    if (hex.x > 0 && map[hex.y][hex.x - 1]) {
                        map[hex.y][hex.x - 1].direction = "W";
                        result.push(map[hex.y][hex.x - 1]);
                    }

                    // check neigbour right
                    if (map[hex.y][hex.x + 1]) {
                        map[hex.y][hex.x + 1].direction = "E";
                        result.push(map[hex.y][hex.x + 1]);
                    }
                }

                // check neighbours above
                if (hex.y > 0 && map[hex.y - 1]) {
                    if (map[hex.y - 1][hex.x]) {
                        if (hex.y % 2 == 0) {
                            map[hex.y - 1][hex.x].direction = "NE";
                        } else {
                            map[hex.y - 1][hex.x].direction = "NW";
                        }

                        result.push(map[hex.y - 1][hex.x]);
                    }

                    if (hex.y % 2 == 0) {
                        if (map[hex.y - 1][hex.x - 1]) {
                            map[hex.y - 1][hex.x - 1].direction = "NW";
                            result.push(map[hex.y - 1][hex.x - 1]);
                        }
                    } else {
                        if (map[hex.y - 1][hex.x + 1]) {
                            map[hex.y - 1][hex.x + 1].direction = "NE";
                            result.push(map[hex.y - 1][hex.x + 1]);
                        }
                    }
                }

                // check neighbours below
                if (map[hex.y + 1]) {
                    if (map[hex.y + 1][hex.x]) {
                        if (hex.y % 2 == 0) {
                            map[hex.y + 1][hex.x].direction = "SE";
                        } else {
                            map[hex.y + 1][hex.x].direction = "SW";
                        }

                        result.push(map[hex.y + 1][hex.x]);
                    }

                    if (hex.y % 2 == 0) {
                        if (map[hex.y + 1][hex.x - 1]) {
                            map[hex.y + 1][hex.x - 1].direction = "SW";
                            result.push(map[hex.y + 1][hex.x - 1]);
                        }
                    } else {
                        if (map[hex.y + 1][hex.x + 1]) {
                            map[hex.y + 1][hex.x + 1].direction = "SE";
                            result.push(map[hex.y + 1][hex.x + 1]);
                        }
                    }
                }

                return result;
            },
            calculateProbabilitiesOnWeightsOfHexTypes : (arrayOfHexTypes, sumOfWeights) => {
                let probabilityIncrementor = 0;
                for (const hexType of arrayOfHexTypes) {
                    const localProbability = hexType.weight / sumOfWeights;
                    hexType.leftProbability = probabilityIncrementor;
                    hexType.rightProbability = probabilityIncrementor + localProbability;
                    probabilityIncrementor = hexType.rightProbability;
                }
            },
            addWeightToHexType : (hexTypes, typeName, weight, hex) => {
                let _weight = 0;
                for (let i = 0; i < CONFIG.MAP.SPOT.MAX_AMOUNT && _weight == 0; i++) {
                    const
                        distance = Controller.getDistance(hex.x, hex.y, CONFIG.MAP.SPOT.HEXS[i].x, CONFIG.MAP.SPOT.HEXS[i].y),
                        mf = 1 / (1 + distance),
                        p1 = !CONFIG.MAP.SPOT.HEXS[i].use || CONFIG.MAP.SPOT.HEXS[i].r >= distance || random() < mf,
                        p2 = CONFIG.MAP.SPOT.HEXS[i].use && typeName == CONFIG.BASIC_TYPE.name;

                    _weight = (p1 || p2 ? weight : 0);
                }

                if (!hexTypes[typeName]) {
                    hexTypes[typeName] = {
                        name : typeName,
                        weight: _weight
                    };
                } else {
                    hexTypes[typeName].weight += _weight;
                }
            },
            generate : _ => {
                if (isNaN(CONFIG.MAP.WIDTH) || isNaN(CONFIG.MAP.HEIGHT) || CONFIG.MAP.WIDTH <= 0 || CONFIG.MAP.HEIGHT <= 0)
                    return;

                // create all hexes
                const hexes = [];
                for (let x = 0; x < CONFIG.MAP.WIDTH; x++)
                    for (let y = 0; y < CONFIG.MAP.HEIGHT; y++) {
                        const hex = Controller.createHex(x, y);
                        if (CONFIG.MAP.CONQUEST_AREA?.HEXS[x]?.[y]) hex.inConquestArea = true;
                        hexes.push(hex);
                    }

                Controller.shuffleArray(hexes); // shuffle hexes

                // generate landscape
                let nonStandardHexCounter = CONFIG.MAP.MAX_DENSITY,
                    waterHexCounter = CONFIG.MAP.MAX_DENSITY,
                    genDone = false,
                    _hexes = hexes,
                    hexes2 = [],
                    iterator = 2 + Math.floor(random() * 49),
                    hexCount = 0;

                const map = [],
                    HALF_COUNTER = nonStandardHexCounter / 2;

                while(!genDone && --iterator > 0) {
                    hexes2 = [];
                    for (const hex of _hexes) {
                        const isConquest = hex.inConquestArea,
                            isRiver = CONFIG.MAP.RIVER && CONFIG.MAP.RIVER.HEXS && CONFIG.MAP.RIVER.HEXS[hex.x]
                                && CONFIG.MAP.RIVER.HEXS[hex.x][hex.y],
                            isFormation = CONFIG.MAP.FORMATION && CONFIG.MAP.FORMATION.HEXS && CONFIG.MAP.FORMATION.HEXS[hex.x]
                                && CONFIG.MAP.FORMATION.HEXS[hex.x][hex.y],
                            hexIsSet = hex.type && hex.type.name != CONFIG.BASIC_TYPE.name;

                        let geodeHT;
                        if (!isRiver && CONFIG.MAP.GEODES && CONFIG.MAP.GEODES.length) {
                            let geode = CONFIG.MAP.GEODES.find(obj => obj && obj.core && obj.core.coords[hex.x] && obj.core.coords[hex.x][hex.y]),
                                isFrame = false;
                            if (geode) {
                                geodeHT = geode.core;
                            } else {
                                geode = CONFIG.MAP.GEODES.find(obj => obj && obj.framing && obj.framing.coords[hex.x] && obj.framing.coords[hex.x][hex.y]);
                                if (geode) {
                                    geodeHT = geode.framing;
                                    isFrame = true;
                                }
                            }

                            if (!geode || !geode.state) {
                                geodeHT = null;
                            } else {
                                const stateCheck = random();
                                if (stateCheck > geode.state || isFrame && stateCheck > geode.state/(geode.numberOfHexes / 3)
                                    && geodeHT.hexType.name == "CLIFF")
                                {
                                    geodeHT = null;
                                }
                            }
                        }

                        if (isRiver && waterHexCounter > 0 && !hexIsSet) {
                            Renderer.setTypeToHex(hex, CONFIG.MAP.RIVER.HEXS[hex.x][hex.y]);
                            if (CONFIG.MAP.RIVER.HEXS[hex.x][hex.y].name != CONFIG.BASIC_TYPE.name) {
                                nonStandardHexCounter--;
                                waterHexCounter--;
                            }
                        } else if (geodeHT && /*nonStandardHexCounter > 0 &&*/ (!isConquest || geodeHT.hexType.name != "CLIFF")) {
                            Renderer.setTypeToHex(hex, geodeHT.hexType);
                            //hex.effects.BURNING = true;
                            if (geodeHT.hexType.name != CONFIG.BASIC_TYPE.name) {
                                nonStandardHexCounter--;
                                waterHexCounter--;
                            }
                        } else if (isFormation && nonStandardHexCounter > 0 /*&& !hexIsSet*/) {
                            Renderer.setTypeToHex(hex, CONFIG.MAP.FORMATION.HEXS[hex.x][hex.y]);
                            if (CONFIG.MAP.FORMATION.HEXS[hex.x][hex.y].name != CONFIG.BASIC_TYPE.name) {
                                nonStandardHexCounter--;
                            }
                        } else if (CONFIG.MAP.GRID.hexType
                            && (hex.x % CONFIG.MAP.GRID.everyX == 0) && (hex.y % CONFIG.MAP.GRID.everyX == 0)
                            && !(isConquest && CONFIG.MAP.GRID.hexType.name == "CLIFF")
                            /*&& ((nonStandardHexCounter > 0 && !CONFIG.MAP.GRID.hexType.name.endsWith("WATER"))
                                    || (waterHexCounter > 0 && CONFIG.MAP.GRID.hexType.name.endsWith("WATER")))*/
                            && random() > 0.25
                        ) {
                            Renderer.setTypeToHex(hex, CONFIG.MAP.GRID.hexType);
                            if (!hexIsSet) {
                                if (CONFIG.MAP.GRID.hexType.name.endsWith("WATER")) {
                                    waterHexCounter--;
                                } else {
                                    nonStandardHexCounter--;
                                }
                            }
                        } else if (nonStandardHexCounter > 0 && !hexIsSet) {
                            const neighbours = Map.getNeighbours(map, hex),
                                HALF_COUNTER_REACHED = nonStandardHexCounter < HALF_COUNTER;

                            // count local hex types
                            const localHexTypes = {};
                            let countNeighbours = 0;
                            for (const neighbourHex of neighbours) {
                                if (neighbourHex.type.name != CONFIG.BASIC_TYPE.name)
                                    countNeighbours++;

                                const dir = CONFIG.MAP.FAVORITE_DIRECTION.value;
                                Map.addWeightToHexType(localHexTypes, neighbourHex.type.name, averageWeight, hex);
                                if (CONFIG.MAP.FAVORITE_DIRECTION.prob <= 0.5 && (neighbourHex.direction == dir
                                    || neighbourHex.direction == CONFIG.MAP.DIRECTIONS[dir]))
                                {
                                    Map.addWeightToHexType(localHexTypes, neighbourHex.type.name, averageWeight * 2, hex);
                                }

                                // do more wood near water
                                if (neighbourHex.type.name == "SHALLOW_WATER" || neighbourHex.type.name == "DEEP_WATER") {
                                    if (CONFIG.HEX.TYPES.WOOD.weight
                                        && configForm[CONFIG.HEX.TYPES.WOOD.prefabName + "Included"]
                                        && configForm[CONFIG.HEX.TYPES.WOOD.prefabName + "Included"].checked)
                                    {
                                        Map.addWeightToHexType(localHexTypes, "WOOD", averageWeight * 2, hex);
                                    }

                                    if (CONFIG.HEX.TYPES.WOOD_ON_BOULDER.weight
                                        && configForm[CONFIG.HEX.TYPES.WOOD_ON_BOULDER.prefabName + "Included"]
                                        && configForm[CONFIG.HEX.TYPES.WOOD_ON_BOULDER.prefabName + "Included"].checked)
                                    {
                                        Map.addWeightToHexType(localHexTypes, "WOOD_ON_BOULDER", averageWeight, hex);
                                    }

                                    if (CONFIG.HEX.TYPES.WOOD_ON_DEBRIS.weight
                                        && configForm[CONFIG.HEX.TYPES.WOOD_ON_DEBRIS.prefabName + "Included"]
                                        && configForm[CONFIG.HEX.TYPES.WOOD_ON_DEBRIS.prefabName + "Included"].checked)
                                    {
                                        Map.addWeightToHexType(localHexTypes, "WOOD_ON_DEBRIS", averageWeight * 0.75, hex);
                                    }
                                }
                            }

                            if (countNeighbours <= 0 && HALF_COUNTER_REACHED && iterator > 1) {
                                hexes2.push(hex);
                                continue;
                            }

                            // merge local weight with overall ones
                            for (const overallHexType of Object.values(CONFIG.HEX.TYPES))
                                Map.addWeightToHexType(localHexTypes, overallHexType.name, overallHexType.weight, hex);

                            // calculate local hex type probabilities
                            const
                                localHexTypesArr = Object.values(localHexTypes),
                                arrayOfLocalWeights = localHexTypesArr.map(hexType => hexType.weight),
                                sumOfLocalWeights = arrayOfLocalWeights.reduce((a, b) => a + b, 0);

                            Map.calculateProbabilitiesOnWeightsOfHexTypes(localHexTypesArr, sumOfLocalWeights);

                            // throw probability, no cliffs in the cap zone.
                            let thrownHexType, probabilityThrow, throwsLimit = 4;
                            while ((--throwsLimit > 0) && (!thrownHexType || (isConquest && thrownHexType.name == "CLIFF"))) {
                                probabilityThrow = random();
                                for (const localHexType of localHexTypesArr) {
                                    if (probabilityThrow >= localHexType.leftProbability &&
                                        probabilityThrow < localHexType.rightProbability)
                                    {
                                        thrownHexType = CONFIG.HEX.TYPES[localHexType.name];
                                        break;
                                    }
                                }
                            }

                            if (!thrownHexType || (isConquest && thrownHexType.name == "CLIFF"))
                                thrownHexType = CONFIG.BASIC_TYPE;

                            Renderer.setTypeToHex(hex, thrownHexType);
                            if (thrownHexType.name != /*CONFIG.BASIC_TYPE*/CONFIG.HEX.TYPES.FLAT.name)
                                nonStandardHexCounter--;

                        } else if (!hex.type) {
                            let chosenBiom;
                            if (CONFIG.MAP.BIOMS && CONFIG.MAP.BIOMS.length) {
                                let dist;
                                if (CONFIG.MAP.BIOM.SHARP_EDGES) {
                                    let distance = Number.MAX_SAFE_INTEGER;
                                    for (let biom of CONFIG.MAP.BIOMS) {
                                        dist = Controller.getDistance(hex.x, hex.y, biom.x, biom.y);
                                        if (dist < distance) {
                                            distance = dist;
                                            chosenBiom = biom;
                                        }
                                    }
                                } else {
                                    let distSum = 0,
                                        distProbs = [],
                                        md = Math.max(CONFIG.MAP.WIDTH, CONFIG.MAP.HEIGHT);

                                    for (let biom of CONFIG.MAP.BIOMS) {
                                        dist = Controller.getDistance(hex.x, hex.y, biom.x, biom.y);
                                        distSum += (md - dist);
                                        distProbs.push({
                                            distSum : distSum,
                                            biom : biom
                                        });
                                    }

                                    const thrownDistProb = Controller.getRandomBetween(0, distSum);
                                    for (let distProb of distProbs) {
                                        if (thrownDistProb > distProb.distSum)
                                            continue;

                                        chosenBiom = distProb.biom;
                                        break;
                                    }
                                }
                            }

                            Renderer.setTypeToHex(hex, (chosenBiom && chosenBiom.type ? chosenBiom.type : CONFIG.BASIC_TYPE));
                        }

                        hexCount++;
                        if (CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT > 0 && CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT < hexCount) {
                            if (random() > CONFIG.NON_STANDARD_BASIC_TYPE_PROBABILITY) {
                                CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT += (CONFIG.MAP.SQUARE - CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT) * random();
                                if (CONFIG.BASIC_TYPE.name == CONFIG.HEX.TYPES.FLAT.name) {
                                    let typeCheckLimit = 6;
                                    while (CONFIG.BASIC_TYPE.name == CONFIG.HEX.TYPES.FLAT.name && (--typeCheckLimit > 0))
                                        CONFIG.BASIC_TYPE = Map.chooseBasicType();

                                } else {
                                    CONFIG.BASIC_TYPE = CONFIG.HEX.TYPES.FLAT;
                                }
                            } else {
                                CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT = 0;
                                CONFIG.BASIC_TYPE = CONFIG.HEX.TYPES.FLAT;
                            }

                        } else {
                            //CONFIG.BASIC_TYPE = CONFIG.HEX.TYPES.FLAT;
                        }

                        // apply enviromental objects
                        if (hex.type.name != "CLIFF" /*&& hex.type.name != "SHALLOW_WATER" && hex.type.name != "DEEP_WATER"*/) {
                            const
                                d = CONFIG.ENVIRONMENTAL_OBJECTS.USE_FIRST,
                                eoIdx = Math.floor(random() * d),
                                eoProb = random() * 100 * CONFIG.ENVIRONMENTAL_OBJECTS.weightModifier[eoIdx];
                            /*
                            eoIdx = Math.round(d / (d - random() * d + 1) - 1), // bigger hideouts have lower probability
                            eoProb = random() * 100;
                            */

                            if (CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPE == CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPES.RANDOM) {
                                if (eoProb <= CONFIG.ENVIRONMENTAL_OBJECTS.weight) {
                                    hex.environmentalObj = CONFIG.ENVIRONMENTAL_OBJECTS.appearance[eoIdx];
                                }
                            } else if (CONFIG.MAP.BLOCKING_SPOT && CONFIG.MAP.BLOCKING_SPOT.length) {
                                const distance = Controller.getDistance(CONFIG.MAP.BLOCKING_SPOT[0].x, CONFIG.MAP.BLOCKING_SPOT[0].y, hex.x, hex.y),
                                    diffDnR = distance / CONFIG.MAP.BLOCKING_SPOT[0].r,// * 0.75 + 0.25,
                                    mf = (CONFIG.MAP.BLOCKING_SPOT[0].reverse ? 1 - diffDnR : diffDnR) / (CONFIG.ENVIRONMENTAL_OBJECTS.amplifier || 1);
                                if (distance <= CONFIG.MAP.BLOCKING_SPOT[0].r && (mf * eoProb <= CONFIG.ENVIRONMENTAL_OBJECTS.weight)) {
                                    hex.environmentalObj = CONFIG.ENVIRONMENTAL_OBJECTS.appearance[eoIdx];
                                    if (CONFIG.MAP.BLOCKING_SPOT[0].type
                                        && CONFIG.MAP.BLOCKING_SPOT[0].type.name != "CLIFF"
                                        && random() <= 0.75)
                                    {
                                        hex.type = CONFIG.MAP.BLOCKING_SPOT[0].type;
                                    }
                                }
                            } else if (CONFIG.MAP.BLOCKING_LINE && CONFIG.MAP.BLOCKING_LINE.HEXS &&
                                CONFIG.MAP.BLOCKING_LINE.HEXS[hex.x] && CONFIG.MAP.BLOCKING_LINE.HEXS[hex.x][hex.y])
                            {
                                if (eoProb <= CONFIG.ENVIRONMENTAL_OBJECTS.weight * CONFIG.MAP.BLOCKING_LINE.WEIGHT_MODIFIER) {
                                    hex.environmentalObj = CONFIG.ENVIRONMENTAL_OBJECTS.appearance[eoIdx];
                                    if ((typeof CONFIG.MAP.BLOCKING_LINE.HEXS[hex.x][hex.y] == 'object')
                                        && CONFIG.MAP.BLOCKING_LINE.HEXS[hex.x][hex.y].name != "CLIFF"
                                        && random() <= 0.75)
                                    {
                                        hex.type = CONFIG.MAP.BLOCKING_LINE.HEXS[hex.x][hex.y];
                                    }
                                }
                            } else if (CONFIG.MAP.BLOCKING_HEX_TYPE && CONFIG.MAP.BLOCKING_HEX_TYPE == hex.type.name &&
                                eoProb <= CONFIG.ENVIRONMENTAL_OBJECTS.weight)
                            {
                                hex.environmentalObj = CONFIG.ENVIRONMENTAL_OBJECTS.appearance[eoIdx];
                            } else {
                                delete hex.environmentalObj;
                            }
                        }

                        if (!map[hex.y])
                            map[hex.y] = [];

                        if (!map[hex.y][hex.x])
                            map[hex.y][hex.x] = hex;
                    }

                    genDone = true;
                    if (hexes2.length) {
                        _hexes = hexes2;
                        genDone = false;
                    }
                }

                // apply effects
                if ((configForm.fireEffect && configForm.fireEffect.checked) || (configForm.smokeEffect && configForm.smokeEffect.checked)) {
                    for (const hex of hexes) {
                        const neighbours = Map.getNeighbours(map, hex);
                        let probabilityToBurn = CONFIG.ENVIRONMENTAL_EFFECTS.BURNING.TILE[hex.type.name][WEIGHT.NORMAL],
                            probabilityToSmoke = CONFIG.ENVIRONMENTAL_EFFECTS.SMOKE_OR_STEAM.TILE[hex.type.name][WEIGHT.NORMAL];

                        for (const neighbourHex of neighbours) {
                            if (neighbourHex.type.name == "LAVA") {
                                probabilityToBurn += CONFIG.ENVIRONMENTAL_EFFECTS.BURNING.TILE[hex.type.name][WEIGHT.ON_FIRE];
                                probabilityToSmoke += CONFIG.ENVIRONMENTAL_EFFECTS.SMOKE_OR_STEAM.TILE[hex.type.name][WEIGHT.ON_FIRE];
                            } else if (neighbourHex.effects.BURNING) {
                                probabilityToBurn += CONFIG.ENVIRONMENTAL_EFFECTS.BURNING.TILE[hex.type.name][WEIGHT.NEAR_FIRE];
                                probabilityToSmoke += CONFIG.ENVIRONMENTAL_EFFECTS.SMOKE_OR_STEAM.TILE[hex.type.name][WEIGHT.NEAR_FIRE];
                            }
                        }

                        // burning
                        let thrownProbability = WEIGHT.DIVISOR * random();
                        hex.effects.BURNING = configForm.fireEffect && configForm.fireEffect.checked && (thrownProbability <= probabilityToBurn);

                        // smoke or steam
                        if (hex.effects.BURNING)
                            probabilityToSmoke += CONFIG.ENVIRONMENTAL_EFFECTS.SMOKE_OR_STEAM.TILE[hex.type.name][WEIGHT.ON_FIRE];

                        thrownProbability = WEIGHT.DIVISOR * random();
                        hex.effects.SMOKE_OR_STEAM = configForm.smokeEffect && configForm.smokeEffect.checked && (thrownProbability <= probabilityToSmoke);
                    }
                }

                return {
                    map : hexes,
                    width : CONFIG.MAP.WIDTH,
                    height : CONFIG.MAP.HEIGHT
                };
            },
            chooseBasicType : _ => {
                let check = 30, foundType, _el, _w;
                try {
                    while (check > 0) {
                        foundType = CONFIG.BASIC_TYPES[Math.floor(random() * CONFIG.BASIC_TYPES.length)];
                        _el = CONFIG.HEX.TYPES[foundType.name].el;
                        _w = (_el && _el.value ? parseInt(_el.value) : 0);
                        if (configForm[foundType.prefabName + "Included"] && configForm[foundType.prefabName + "Included"].checked && _w) {
                            check = 0;
                            return foundType;
                        }

                        check--;
                    }

                    return CONFIG.HEX.TYPES.FLAT;
                } catch (e) {
                    throw "ERR in chooseBasicType: " + e + "(" + foundType + ", " + _el + ", " + _w + ")";
                }
            }
        },
        Renderer = {
            setTypeToHex(hex, type) {
                if (type && CONFIG.HEX.TYPES[type.name]?.maxOfType >= 1) {
                    CONFIG.HEX.TYPES[type.name].maxOfType--;
                    hex.type = type;
                } else {
                    hex.type = CONFIG.HEX.TYPES.FLAT;
                }
            }
        },
        Controller = {
            setDefaultConfigForm : () => {
                configForm = {
                    areaPrefab : {
                        value: -1,
                        options : [
                            {value:'{"flat":99,"wood":10,"boulder":18,"building":4,"cliff":10,"shallowWater":5,"deepWater":2,"lava":1,"river1":0,"river2":0,"mud":3,"factory":2}'},
                            {value:'{"flat":35,"wood":120,"boulder":15,"building":1,"cliff":4,"shallowWater":15,"deepWater":3,"lava":1,"river1":0,"river2":1,"mud":6,"factory":1}'},
                            {value:'{"flat":35,"wood":1,"boulder":12,"building":1,"cliff":5,"shallowWater":1,"deepWater":1,"lava":15,"river1":0,"river2":0,"mud":1,"factory":1}'},
                            {value:'{"flat":50,"wood":5,"boulder":2,"building":13,"cliff":1,"shallowWater":2,"deepWater":0,"lava":0,"river1":0,"river2":0,"mud":1,"factory":4}'},
                            {value:'{"flat":35,"wood":3,"boulder":40,"building":1,"cliff":6,"shallowWater":4,"deepWater":4,"lava":1,"river1":0,"river2":1,"mud":4,"factory":4}'},
                            {value:'{"flat":30,"wood":0,"boulder":5,"building":0,"cliff":30,"shallowWater":1,"deepWater":1,"lava":1,"river1":0,"river2":0,"mud":5,"factory":1}'},
                            {value:'{"flat":1,"wood":1,"boulder":1,"building":5,"cliff":1,"shallowWater":25,"deepWater":100,"lava":0,"river1":0,"river2":0,"mud":8,"factory":1}'},
                            {value:'{"flat":1,"wood":16,"boulder":1,"building":1,"cliff":2,"shallowWater":40,"deepWater":7,"lava":0,"river1":0,"river2":0,"mud":30,"factory":1}'},
                            {value:'{"flat":1,"wood":1,"boulder":1,"building":1,"cliff":1,"shallowWater":1,"deepWater":0,"lava":0,"river1":0,"river2":0,"mud":1,"factory":1}'},
                            {value:'{"flat":1,"wood":1,"boulder":1,"building":1,"cliff":1,"shallowWater":1,"deepWater":1,"lava":1,"river1":0,"river2":0,"mud":1,"factory":1}'}
                        ]
                    },
                    flatWeight : {value:0},
                    woodWeight : {value:0},
                    boulderWeight : {value:0},
                    buildingWeight : {value:0},
                    cliffWeight : {value:0},
                    shallowWaterWeight : {value:0},
                    deepWaterWeight : {value:0},
                    lavaWeight : {value:0},
                    mudWeight : {value:0},
                    factoryWeight : {value:0},

                    flatIncluded : {checked:true},
                    woodIncluded : {checked:true},
                    boulderIncluded : {checked:true},
                    buildingIncluded : {checked:true},
                    cliffIncluded : {checked:true},
                    shallowWaterIncluded : {checked:true},
                    deepWaterIncluded : {checked:true},
                    lavaIncluded : {checked:true},
                    mudIncluded : {checked:true},
                    factoryIncluded : {checked:true},

                    maxHexDensity : {},
                    blockingObjectsWeight : {},
                    river1 : {},
                    river2 : {},
                    conquestMode: CAP_ZONE.ABSENT,
                    hexWidth : {value:83},
                    hexHeight: {value:90},
                    mapWidth : {value:17},
                    mapHeight : {value:17},
                    conquestAreaDiameter: 3
                };

                return configForm;
            },
            /**
             * Переводит число из одного диапазона в другой.
             */
            mapRange : (value, oldMin, oldMax, newMin, newMax) => {
                return ((value - oldMin) * (newMax - newMin)) / (oldMax - oldMin) + newMin;
            },
            /**
             * Усекает value до количества decimalPlaces после запятой.
             * decimalPlaces = 2 by default.
             */
            truncateToDecimals : (value, decimalPlaces = 2) => {
                // 1. Превращаем входные данные в числа и защищаем от NaN
                const num = Number(value);
                const places = Math.max(0, Math.trunc(Number(decimalPlaces)));

                if (!Number.isFinite(num) || Number.isNaN(places)) {
                    return 0; // Или можно выбрасывать ошибку: throw new TypeError('...');
                }

                // 2. Считаем множитель
                const factor = 10 ** places;

                // 3. Усекаем (работает корректно и для положительных, и для отрицательных)
                return Math.trunc(num * factor) / factor;
            },
            getDistance : (x1, y1, x2, y2) => {
                return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
            },
            getRandomBetween : (a=0, b=1) => {
                return a + random() * (b - a);
            },
            /**
             * @returns {number} логарифм числа a по основанию b.
             */
            logarithm : (a, b) => {
                return Math.log(a) / Math.log(b);
            },
            /**
             * Масштабирует значение от 0 до 1 по логарифмической кривой.
             * @param {number} value - Входное значение в диапазоне.
             * @param {number} from - Начальная степень для основания (по умолчанию 1).
             * @param {number} to - Конечная степень для основания (по умолчанию 7).
             * @param {number} base - Основание логарифма (по умолчанию 1.75).
             * 		чем выше, тем сильнее редкие числа сдвигаются к концу.
             * @returns {number} Масштабированное значение.
             */
            logarithmicScale : (value, from = 0, to = 7, base = 1.75) => {
                if (value < 0) value = 0;
                if (value > 1) value = 1;
                const a = 1.1,
                    minArg = 0,
                    maxArg = 1,
                    minBasePow = base ** from,
                    maxBasePow = base ** to,
                    minDiv = minBasePow * (a - minArg),
                    maxDiv = maxBasePow * (a - maxArg),
                    avalue = a - value,
                    // С интерполяцией внутри аргумента логарифма
                    scaledBasePow = Controller.mapRange(value, minArg, maxArg, minDiv, maxDiv),
                    logArg = scaledBasePow / avalue;
                return Controller.logarithm(logArg, base);
            },
            /**
             * Масштабирует значение от 0 до 1 по экпоненциальной кривой.
             * @param {number} value - Входное значение в диапазоне.
             * @param {number} from - Нижняя граница (по умолчанию 1).
             * @param {number} to - Верхняя граница (по умолчанию 7).
             * @param {number} base - Сила смещения (по умолчанию 1.75).
             * 		Чем выше, тем сильнее редкие числа сдвигаются к концу.
             * @returns {number} Масштабированное значение.
             */
            exponentialScale : (value, from = 0, to = 7, base = 1.75) => {
                if (value < 0) value = 0;
                if (value > 1) value = 1;
                const biased = (Math.exp(base * value) - 1) / (Math.exp(base) - 1);
                return Controller.mapRange(biased, 0, 1, from, to);
            },
            chooseRandomPrefab : _ => {
                if (random() < 0.75) {
                    const
                        prefabOptions = configForm.areaPrefab.options,
                        selectedOption = prefabOptions[Math.floor(random()*(prefabOptions.length - 1)) + 1];

                    return JSON.parse(selectedOption.value);
                }

                const prefab = {"river2":0};
                let currentWeight = 100, mf = 100, i = 0;
                prefab[CONFIG.BASIC_TYPE.prefabName] = currentWeight;
                Controller.shuffleArray(CONFIG.TYPES_ARR);
                for(const hTypeName of CONFIG.TYPES_ARR) {
                    if (prefab[hTypeName.prefabName] || prefab[hTypeName.prefabName] == 0)
                        continue;

                    i++;
                    currentWeight *= Math.floor(modifiers[Math.floor(random() * modifiers.length)]);
                    if (currentWeight == 0) {
                        mf /= i;
                        currentWeight = Math.floor(mf);
                    }

                    prefab[hTypeName.prefabName] = currentWeight;
                }

                return prefab;
            },
            setPrefab: prefabJson => {
                for (const name of Object.keys(prefabJson)) {
                    let el = prefabJson[name];
                    if (configForm[name + "Weight"])
                        el = configForm[name + "Weight"];
                    else
                        el = configForm[name];

                    if (el) {
                        el.value = prefabJson[name];
                    }
                }
            },
            shuffleArray: (arr) => {
                for (let i = 0; i < arr.length; i++) {
                    const j = Math.floor(arr.length * random());
                    [arr[i], arr[j]] = [arr[j], arr[i]];
                }
            },
            createHex : (x, y, hexType) => {//if(!hexType)console.log("createHex no hexType");
                const result = {
                    x : x,
                    y : y,
                    effects : {}
                };

                if (hexType) {
                    Renderer.setTypeToHex(result, hexType);
                }
                return result;
            },
            selectRandomType : withBasic => {
                if (!CONFIG.TYPES_ARR) return;
                Controller.shuffleArray(CONFIG.TYPES_ARR);
                for (const ht of CONFIG.TYPES_ARR) {
                    if ((withBasic || ht.name != CONFIG.BASIC_TYPE.name)
                        && configForm[ht.prefabName + "Included"]
                        && configForm[ht.prefabName + "Included"].checked
                        && configForm[ht.prefabName + "Weight"]
                        && configForm[ht.prefabName + "Weight"].value != 0)
                    {
                        return ht;
                    }
                }
            },
            applyConfig : _ => {
                CONFIG.MAP.BIOM.SHARP_EDGES_VALUE = random();
                CONFIG.BASIC_TYPES = [CONFIG.HEX.TYPES.FLAT, CONFIG.HEX.TYPES.FLAT, CONFIG.HEX.TYPES.LAVA, CONFIG.HEX.TYPES.MUD,
                    CONFIG.HEX.TYPES.WOOD, CONFIG.HEX.TYPES.SHALLOW_WATER, CONFIG.HEX.TYPES.BOULDERS, CONFIG.HEX.TYPES.DEBRIS,
                    CONFIG.HEX.TYPES.DEEP_WATER, CONFIG.HEX.TYPES.DEBRIS_IN_WATER, CONFIG.HEX.TYPES.WOOD_ON_BOULDER];

                CONFIG.TYPES_ARR = [CONFIG.HEX.TYPES.FLAT, CONFIG.HEX.TYPES.WOOD, CONFIG.HEX.TYPES.SHALLOW_WATER, CONFIG.HEX.TYPES.LAVA, CONFIG.HEX.TYPES.DEBRIS,
                    CONFIG.HEX.TYPES.BOULDERS, CONFIG.HEX.TYPES.BUILDING, CONFIG.HEX.TYPES.CLIFF, CONFIG.HEX.TYPES.DEEP_WATER, CONFIG.HEX.TYPES.WOOD_ON_DEBRIS,
                    CONFIG.HEX.TYPES.DEBRIS_IN_WATER, CONFIG.HEX.TYPES.WOOD_ON_BOULDER, CONFIG.HEX.TYPES.MUD, CONFIG.HEX.TYPES.FACTORY];
                CONFIG.BASIC_TYPE = CONFIG.HEX.TYPES.FLAT;
                CONFIG.MAP.FAVORITE_DIRECTION = {
                    value : Object.keys(CONFIG.MAP.DIRECTIONS)[Math.floor(random() * Object.keys(CONFIG.MAP.DIRECTIONS).length)],
                    prob : random()
                };

                // set random prefab
                if (configForm.areaPrefab.value == -1) {
                    Controller.setPrefab(Controller.chooseRandomPrefab());
                    let randomVal = random();
                    configForm.maxHexDensity.value = 23 + (randomVal > 0.54 ?
                        0 :
                        (randomVal > 0.13 ?
                                Controller.getRandomBetween(-10, 30) :
                                Controller.getRandomBetween(-16, 48)
                        ));

                    configForm.blockingObjectsWeight.value = random() < 0.55 ? 5 + random() * 16 : 0;
                    randomVal = random() * 100;
                    configForm.river1.value = randomVal < 95 ? 0 : randomVal < 98 ? 1 : 2;
                    randomVal = random() * 100;
                    configForm.river2.value = randomVal < 88 ? 0 : randomVal < 96 ? 1 : 2;
                    const modes = Object.values(CAP_ZONE);
                    configForm.conquestMode = modes[Math.floor(random() * modes.length)];
                }

                CONFIG.HEX.WIDTH = parseInt(configForm.hexWidth.value);
                CONFIG.HEX.HEIGHT = parseInt(configForm.hexHeight.value);
                CONFIG.HEX.HALF_WIDTH = CONFIG.HEX.WIDTH / 2;
                CONFIG.HEX.QUARTER_OF_WIDTH = CONFIG.HEX.WIDTH * 0.25;
                CONFIG.HEX.THREE_QUARTER_OF_WIDTH = CONFIG.HEX.WIDTH * 0.75;
                CONFIG.HEX.THIRD_OF_HEIGHT = CONFIG.HEX.HEIGHT * 0.25;
                CONFIG.HEX.THREE_QUARTER_OF_HEIGHT = CONFIG.HEX.HEIGHT - CONFIG.HEX.THIRD_OF_HEIGHT;
                CONFIG.HEX.SHIFT_LEFT = CONFIG.HEX.WIDTH / 2;
                CONFIG.HEX.SHIFT_TOP = CONFIG.HEX.HEIGHT / 2;

                CONFIG.MAP.WIDTH = parseInt(configForm.mapWidth.value);
                CONFIG.MAP.HEIGHT = parseInt(configForm.mapHeight.value);
                CONFIG.MAP.SQUARE = CONFIG.MAP.WIDTH * CONFIG.MAP.HEIGHT;
                CONFIG.MAP.TENTH_OF_SQUARE = CONFIG.MAP.SQUARE * 0.1;
                CONFIG.MAP.BASIC_TYPE_SWITCH_LIMIT = random() < CONFIG.NON_STANDARD_BASIC_TYPE_PROBABILITY ?
                    CONFIG.MAP.TENTH_OF_SQUARE + (CONFIG.MAP.SQUARE - CONFIG.MAP.TENTH_OF_SQUARE) * random() * 0.3 : 0;
                CONFIG.MAP.THIRD_OF_WIDTH = CONFIG.MAP.WIDTH * 0.25;
                CONFIG.MAP.THIRD_OF_HEIGHT = CONFIG.MAP.HEIGHT * 0.25;
                CONFIG.MAP.TWO_THIRD_OF_WIDTH = CONFIG.MAP.WIDTH * 0.75;
                CONFIG.MAP.TWO_THIRD_OF_HEIGHT = CONFIG.MAP.HEIGHT * 0.75;
                CONFIG.MAP.FONT_SIZE = (CONFIG.HEX.WIDTH + CONFIG.HEX.HEIGHT) / 3.5;
                CONFIG.MAP.THIRD_OF_FONT_SIZE = CONFIG.MAP.FONT_SIZE / 3;
                CONFIG.MAP.QUARTER_OF_FONT_SIZE = CONFIG.MAP.FONT_SIZE / 4;
                CONFIG.MAP.MAX_DENSITY = configForm.maxHexDensity.value / 100 * CONFIG.MAP.WIDTH * CONFIG.MAP.HEIGHT;
                CONFIG.MAP.LEFT_BORDER = 0;
                CONFIG.MAP.TOP_BORDER = 0;
                CONFIG.MAP.RIGHT_BORDER = CONFIG.MAP.WIDTH - 1;
                CONFIG.MAP.BOTTOM_BORDER = CONFIG.MAP.HEIGHT - 1;

                CONFIG.HEX.MAX_OF_TYPE = Math.floor(CONFIG.MAP.SQUARE * CONFIG.HEX.MAX_OF_TYPE_RATIO);
                CONFIG.TYPES_ARR.forEach((el) => {
                    el.maxOfType = CONFIG.HEX.MAX_OF_TYPE;
                });

                CONFIG.MAP.SPOT.HEXS = [];
                for (let i = 0; i < CONFIG.MAP.SPOT.MAX_AMOUNT; i++) {
                    let SPOT_RADIUS = 1 / Controller.getRandomBetween(2, 6),
                        BOUNDARY_X = CONFIG.MAP.WIDTH * SPOT_RADIUS,
                        BOUNDARY_Y = CONFIG.MAP.HEIGHT * SPOT_RADIUS,
                        RADIUS = Math.ceil((BOUNDARY_X + BOUNDARY_Y) / 2);

                    CONFIG.MAP.SPOT.HEXS.push({
                        r : RADIUS,
                        use : random() < CONFIG.MAP.SPOT.PROBABILITY / (i + 1),
                        x : Math.floor(Controller.getRandomBetween(-BOUNDARY_X / 3, CONFIG.MAP.WIDTH + BOUNDARY_X / 3)),
                        y : Math.floor(Controller.getRandomBetween(-BOUNDARY_Y / 3, CONFIG.MAP.HEIGHT + BOUNDARY_Y / 3)),
                        deltaWeight: CONFIG.WEIGHT_MODIFIER_MAX / RADIUS
                    });
                }

                CONFIG.ENVIRONMENTAL_OBJECTS.weight = parseInt(configForm.blockingObjectsWeight.value);
                CONFIG.ENVIRONMENTAL_OBJECTS.USE_FIRST = Math.ceil(random() * CONFIG.ENVIRONMENTAL_OBJECTS.appearance.length);
                CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPE = Math.floor(random() * Object.values(CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPES).length);
                if (CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPE == CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPES.HEX) {
                    const TMP_TYPE = Controller.selectRandomType(true);
                    if (TMP_TYPE && TMP_TYPE.name)
                        CONFIG.MAP.BLOCKING_HEX_TYPE = TMP_TYPE.name;
                } else {
                    delete CONFIG.MAP.BLOCKING_HEX_TYPE;
                }

                if (CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPE == CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPES.SPOT) {
                    let SPOT_RADIUS = 1 / Controller.getRandomBetween(2, 6),
                        BOUNDARY_X = CONFIG.MAP.WIDTH * SPOT_RADIUS,
                        BOUNDARY_Y = CONFIG.MAP.HEIGHT * SPOT_RADIUS;

                    CONFIG.ENVIRONMENTAL_OBJECTS.amplifier = Controller.getRandomBetween(1, 1.5);
                    CONFIG.MAP.BLOCKING_SPOT = [{
                        r : Math.ceil((BOUNDARY_X + BOUNDARY_Y) / 2 - 0.5),
                        reverse : (random() > 0.5),
                        x : Math.floor(Controller.getRandomBetween(-BOUNDARY_X / 3, CONFIG.MAP.WIDTH + BOUNDARY_X / 3)),
                        y : Math.floor(Controller.getRandomBetween(-BOUNDARY_Y / 3, CONFIG.MAP.HEIGHT + BOUNDARY_Y / 3))
                    }];
                    if (random() <= CONFIG.MAP.SPOT.PROBABILITY) {
                        CONFIG.MAP.BLOCKING_SPOT[0].type = Controller.selectRandomType(true);
                    }
                } else {
                    delete CONFIG.MAP.BLOCKING_SPOT;
                }

                CONFIG.MAP.BLOCKING_LINE.HEXS = {}; // reset
                if (CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPE == CONFIG.ENVIRONMENTAL_OBJECTS.GEN_TYPES.LINE) {
                    CONFIG.MAP.BLOCKING_LINE.WEIGHT_MODIFIER = Controller.getRandomBetween(1, 7);
                    Object.assign(
                        CONFIG.MAP.BLOCKING_LINE.HEXS,
                        Controller.createPolyPaths(
                            (random() <= CONFIG.MAP.FORMATION.PROBABILITY ? Math.floor(random() * 5) : 0),
                            0, 0, CONFIG.MAP.BLOCKING_LINE.DIRECTION_CHANGE_PROBABILITY, null, "BLOCKING_LINE"
                        )
                    );
                } else {
                    delete CONFIG.MAP.BLOCKING_LINE.HEXS;
                }

                // config CONQUEST AREA
                if (configForm.conquestMode == CAP_ZONE.THREE_CIRCLES
                    || configForm.conquestMode == CAP_ZONE.CENTRAL_CIRCLE)
                {
                    const
                        CONQUEST_AREA_DIAMETER = configForm.conquestAreaDiameter,
                        Y_MIDDLE = Math.floor(CONFIG.MAP.HEIGHT / 2),
                        X_START = Math.ceil((CONFIG.MAP.WIDTH - CONQUEST_AREA_DIAMETER) / 2);

                    CONFIG.MAP.CONQUEST_AREA = {HEXS : {}};
                    let x0 = X_START,
                        x1 = X_START,
                        x2 = X_START;
                    for (let w = CONQUEST_AREA_DIAMETER; w > (CONQUEST_AREA_DIAMETER - Math.ceil(CONQUEST_AREA_DIAMETER/2)); w--) {
                        const
                            y1 = Y_MIDDLE + CONQUEST_AREA_DIAMETER - w,
                            y2 = Y_MIDDLE - CONQUEST_AREA_DIAMETER + w,
                            y3 = CONQUEST_AREA_DIAMETER - w,
                            y4 = CONFIG.MAP.HEIGHT + w - 1 - CONQUEST_AREA_DIAMETER;

                        for (let i = 0; i < w; i++) {
                            const _x0 = x0 + i;
                            if (!CONFIG.MAP.CONQUEST_AREA.HEXS[_x0])
                                CONFIG.MAP.CONQUEST_AREA.HEXS[_x0] = {};

                            CONFIG.MAP.CONQUEST_AREA.HEXS[_x0][y1] = true;
                            CONFIG.MAP.CONQUEST_AREA.HEXS[_x0][y2] = true;

                            if (configForm.conquestMode != CAP_ZONE.CENTRAL_CIRCLE) {
                                const _x1 = x1 + i;
                                if (!CONFIG.MAP.CONQUEST_AREA.HEXS[_x1])
                                    CONFIG.MAP.CONQUEST_AREA.HEXS[_x1] = {};

                                CONFIG.MAP.CONQUEST_AREA.HEXS[_x1][y3] = true;

                                const _x2 = x2 + i;
                                if (!CONFIG.MAP.CONQUEST_AREA.HEXS[_x2])
                                    CONFIG.MAP.CONQUEST_AREA.HEXS[_x2] = {};

                                CONFIG.MAP.CONQUEST_AREA.HEXS[_x2][y4] = true;
                            }
                        }

                        x0 += y1 % 2;
                        x1 += y3 % 2;
                        x2 += y4 % 2;
                    }
                } else if (configForm.conquestMode == CAP_ZONE.THREE_LINES) {
                    const
                        LINE_WIDTH = 6,
                        Y_MIDDLE = Math.floor(CONFIG.MAP.HEIGHT / 2),
                        Y_TOP = Math.floor(Y_MIDDLE / 2) - 1,
                        Y_BOTTOM = CONFIG.MAP.BOTTOM_BORDER - Y_TOP,
                        X_START = Math.ceil((CONFIG.MAP.WIDTH - LINE_WIDTH) / 2),
                        LINES = [
                            {x: X_START - 1, y: Y_TOP, w: LINE_WIDTH},
                            {x: X_START, y: Y_MIDDLE, w: LINE_WIDTH - 1},
                            {x: X_START - 1, y: Y_BOTTOM, w: LINE_WIDTH}
                        ];

                    CONFIG.MAP.CONQUEST_AREA = {HEXS : {}};
                    for (let i = 0; i < LINES.length; i++) {
                        for (let _x0 = LINES[i].x; _x0 < LINES[i].x + LINES[i].w; _x0++) {
                            if (!CONFIG.MAP.CONQUEST_AREA.HEXS[_x0])
                                CONFIG.MAP.CONQUEST_AREA.HEXS[_x0] = {};

                            CONFIG.MAP.CONQUEST_AREA.HEXS[_x0][LINES[i].y] = true;
                        }
                    }
                } else {
                    delete CONFIG.MAP.CONQUEST_AREA;
                }
                // config weights
                for (const hexTypeKey of Object.keys(CONFIG.HEX.TYPES)) {
                    const hexTypeName = CONFIG.HEX.TYPES[hexTypeKey].prefabName;
                    if (!CONFIG.HEX.TYPES[hexTypeKey]) continue;

                    CONFIG.HEX.TYPES[hexTypeKey].el = configForm[hexTypeName + "Weight"];

                    const checkEl = configForm[CONFIG.HEX.TYPES[hexTypeKey].prefabName + "Included"];
                    if (!checkEl || !checkEl.checked) {
                        CONFIG.HEX.TYPES[hexTypeKey].weight = 0;
                        continue;
                    }

                    if (CONFIG.HEX.TYPES[hexTypeKey].el)
                        CONFIG.HEX.TYPES[hexTypeKey].weight = parseInt(CONFIG.HEX.TYPES[hexTypeKey].el.value);
                }

                const arrayOfOverallHexTypes = Object.values(CONFIG.HEX.TYPES);
                maxWeight = Math.max(...arrayOfOverallHexTypes.map(hexType => hexType.weight));
                averageWeight = maxWeight / arrayOfOverallHexTypes.length;

                const sch = random() * 100;
                if (sch < 5)
                    averageWeight = 0;
                else if (sch < 15)
                    averageWeight += random() * maxWeight;
                else if (sch < 40)
                    averageWeight += maxWeight;

                // BIOMS
                CONFIG.MAP.BIOMS = [];
                if (random() <= CONFIG.MAP.BIOM.PROBABILITY) {
                    CONFIG.MAP.BIOMS.push(Map.createBiomData(CONFIG.HEX.TYPES.FLAT));
                    for (let i = 0; i < Math.floor(Controller.getRandomBetween(2, 6)); i++) {
                        CONFIG.MAP.BIOMS.push(Map.createBiomData());
                        if (random() < 0.5)
                            CONFIG.MAP.BIOMS.push(Map.createBiomData(CONFIG.HEX.TYPES.FLAT));
                    }
                    //    + Controller.truncateToDecimals(CONFIG.MAP.BIOM.SHARP_EDGES_VALUE)
                    //    + "/" + CONFIG.MAP.BIOM.SHARP_EDGES_CHANCE + ")");
                }

                if (CONFIG.BASIC_TYPE.name == "LAVA") {
                    configForm.river1.value = 0;
                    configForm.river2.value = 0;
                }

                CONFIG.MAP.RIVER.deepWaterProbability = CONFIG.HEX.TYPES.DEEP_WATER.weight <= 0 ? 0 :
                    CONFIG.HEX.TYPES.DEEP_WATER.weight / (CONFIG.HEX.TYPES.SHALLOW_WATER.weight + CONFIG.HEX.TYPES.DEEP_WATER.weight);

                // config RIVER TYPE 1 (old);
                CONFIG.MAP.RIVER.HEXS = {}; // reset rivers
                for (let j = 0; j < configForm.river1.value; j++) {
                    const gf = Controller.getLinearFunction();
                    gf.generate(_ => Controller.generateHexTypeForPath(true));
                    Object.assign(CONFIG.MAP.RIVER.HEXS, gf.HEXS);
                }

                // config RIVER TYPE 2
                if (!CONFIG.MAP.RIVER.HEXS) CONFIG.MAP.RIVER.HEXS = {};
                Object.assign(
                    CONFIG.MAP.RIVER.HEXS,
                    Controller.createPolyPaths(
                        configForm.river2.value, 0, 0, CONFIG.MAP.RIVER.DIRECTION_CHANGE_PROBABILITY, ["DEEP_WATER","SHALLOW_WATER"], "RIVER")
                );

                if (!configForm.river1.value && !configForm.river2.value)
                    delete CONFIG.MAP.RIVER.HEXS;

                /*************************************/
                // GRID = certain hextype recurs in equal interval
                if (random() <= CONFIG.MAP.GRID.PROBABILITY) {
                    CONFIG.MAP.GRID.everyX = Math.floor(Controller.getRandomBetween(2, 7));
                    CONFIG.MAP.GRID.hexType = Controller.selectRandomType(false);
                } else {
                    delete CONFIG.MAP.GRID.hexType;
                }
                /*************************************/
                // FORMATION = polyline that can change direction and hex type
                CONFIG.MAP.FORMATION.HEXS = Controller.createPolyPaths(
                    random() >= CONFIG.MAP.FORMATION.PROBABILITY ? 0 : Math.floor(random() * 5),
                    CONFIG.MAP.FORMATION.NO_HEXTYPE_PROBABILITY
                );
                /*************************************/
                // GEODES
                Controller.createGeodesPaths();
            },
            createPolyPaths : (
                maxPolyPathes,
                noHexTypeChance = 0,
                hexTypeChangeProbability = 0.15,
                directionChangeProbability = 0.39,
                stopByHexTypes, mode
            ) => {
                const result = {};
                if (!maxPolyPathes) return result;

                for (let j = 0; j < maxPolyPathes; j++) {
                    //if (mode == "RIVER") console.log("set RIVER TYPE 2");
                    //if (mode == "BLOCKING_LINE") console.log("set BLOCKING_LINE");
                    Object.assign(result, Controller.createPolyline(
                        noHexTypeChance, hexTypeChangeProbability, directionChangeProbability, stopByHexTypes, mode));
                }

                return result;
            },
            /**
             * Creates GEODES paths.
             * Geode = hex + neighbour hexes around.
             */
            createGeodesPaths: () => {
                if (random() > 0.5) {
                    const geodes = [],
                        directions = Object.keys(CONFIG.MAP.DIRECTIONS);
                    for (let i = 0; i < Math.ceil(Controller.getRandomBetween(0, 3)); i++) {
                        geodes.push(Controller.createGeodePath(directions));
                    }

                    CONFIG.MAP.GEODES = geodes;
                } else {
                    delete CONFIG.MAP.GEODES;
                }
            },
            /**
             * Creates one GEODES path.
             * Geode = hex + neighbour hexes around.
             */
            createGeodePath : directions => {
                // bigger numberOfHexesInGeode => lower probability:
                const numberOfHexesInGeode = Math.floor(Controller.logarithmicScale(random()) + 1);

                Controller.shuffleArray(directions);
                const framing = [],
                    framingHexType = numberOfHexesInGeode > 1 ? Controller.selectRandomType() : null;
                if (framingHexType) for (let i = 0; i < numberOfHexesInGeode - 1; i++) {
                    framing.push(directions[i]);
                }

                const gf = Controller.getLinearFunction(),
                    coreGap = Math.floor(Controller.exponentialScale(random(), 1, 5) + 1);

                gf.generate();
                const coreCoords = {}, frameCoords = {};
                let currentCoreGap = 0;
                for (const cx in gf.HEXS) {
                    for (const cy in gf.HEXS[cx]) {
                        if (currentCoreGap == 0) {
                            currentCoreGap = coreGap;
                        }
                        if (currentCoreGap != coreGap) {
                            currentCoreGap--;
                            continue;
                        }

                        currentCoreGap--;
                        if (!coreCoords[cx]) {
                            coreCoords[cx] = {};
                        }
                        coreCoords[cx][cy] = {x: parseFloat(cx), y: parseFloat(cy)};
                        if (!framingHexType || !framing.length) continue;

                        for (const nb of Map.getHypotheticalNeighbours([], coreCoords[cx][cy])) {
                            if (!framing.includes(nb.dir)) continue;
                            if (!frameCoords[nb.x]) {
                                frameCoords[nb.x] = {};
                            }
                            frameCoords[nb.x][nb.y] = {x: nb.x, y: nb.y};
                        }

                    }
                }

                return {
                    numberOfHexes: numberOfHexesInGeode,
                    state: 0.3 + random() * 0.7, // decides a fusion with the underlying hex type
                    core: {
                        hexType: Controller.selectRandomType(true),
                        coords: coreCoords,
                        gap: coreGap
                    },
                    framing: {
                        hexType: framingHexType,
                        coords: frameCoords
                    }/*,
					rows: {
						quantity: Math.floor(Controller.getRandomBetween(1, 3)),
						quantityWithin: Math.floor(Controller.getRandomBetween(2, 9)),
						gap: Math.floor(Controller.getRandomBetween(2, 6))
					}*/
                };
            },
            /**
             * Creates a polyline as an array with coordinates of a polyline.<br>
             * A polyline is a line that can change direction several times.
             * @param noHexTypeChance
             * @param hexTypeChangeProbability
             * @param directionChangeProbability
             * @param stopByHexTypes an array with hex types by that the path must break.
             * @param mode
             */
            createPolyline : (
                noHexTypeChance = 0,
                hexTypeChangeProbability = 0.15,
                directionChangeProbability = 0.39,
                stopByHexTypes, mode
            ) => {
                const
                    HEXS = {},
                    riverMode = mode == "RIVER",
                    blockingLineMode = mode == "BLOCKING_LINE";
                let startX, startY;
                if (random() <= 0.5) {
                    startX = random() <= 0.5 ? CONFIG.MAP.LEFT_BORDER : CONFIG.MAP.RIGHT_BORDER;
                    startY = Math.floor(Controller.getRandomBetween(0, CONFIG.MAP.HEIGHT));
                } else {
                    startX = Math.floor(Controller.getRandomBetween(0, CONFIG.MAP.WIDTH));
                    startY = random() <= 0.5 ? CONFIG.MAP.TOP_BORDER : CONFIG.MAP.BOTTOM_BORDER;
                }

                let lengthLimit = CONFIG.HEX.WIDTH + CONFIG.HEX.HEIGHT,
                    nextHex = Controller.createHex(startX, startY),
                    hypotheticalNeighbours = Map.getHypotheticalNeighbours(HEXS, nextHex);

                // set initial direction
                Controller.shuffleArray(hypotheticalNeighbours);
                let direction = {};
                if (nextHex.x <= CONFIG.MAP.THIRD_OF_WIDTH)
                    direction.x = 1;
                else if (nextHex.x >= CONFIG.MAP.TWO_THIRD_OF_WIDTH)
                    direction.x = -1;
                else
                    direction.x = hypotheticalNeighbours[0].x - nextHex.x;

                if (nextHex.y <= CONFIG.MAP.THIRD_OF_HEIGHT)
                    direction.y = 1;
                else if (nextHex.y >= CONFIG.MAP.TWO_THIRD_OF_HEIGHT)
                    direction.y = -1;
                else
                    direction.y = hypotheticalNeighbours[0].y - nextHex.y;

                // create chain
                let formationHexType = blockingLineMode ? true : -1,
                    blockingLineHexType = null;
                if (blockingLineMode && random() <= CONFIG.MAP.SPOT.PROBABILITY) {
                    blockingLineHexType = Controller.generateHexTypeForPath(false, noHexTypeChance);
                }
                while (lengthLimit > 0 && nextHex && nextHex.x >= 0 && nextHex.x < CONFIG.MAP.WIDTH && nextHex.y >= 0 && nextHex.y < CONFIG.MAP.HEIGHT) {
                    if (blockingLineHexType) {
                        formationHexType = blockingLineHexType;
                    } else if (formationHexType == -1 || random() < hexTypeChangeProbability) { // probability to change a hex type
                        formationHexType = Controller.generateHexTypeForPath(riverMode, noHexTypeChance);
                    }

                    if (formationHexType && (riverMode || blockingLineMode ||
                        formationHexType.name != "SHALLOW_WATER" && formationHexType.name != "DEEP_WATER"))
                    {
                        if (!HEXS[nextHex.x]) {
                            HEXS[nextHex.x] = {};
                        }
                        if (!HEXS[nextHex.x][nextHex.y]) {
                            HEXS[nextHex.x][nextHex.y] = formationHexType;
                        }

                    }

                    // list to map
                    const nxMap = {};
                    let stop = false;
                    for (let neighbour of Map.getHypotheticalNeighbours(HEXS, nextHex)) {
                        if (!nxMap[neighbour.y])
                            nxMap[neighbour.y] = {};

                        nxMap[neighbour.y][neighbour.x] = neighbour;
                        try {
                            stop = stop || neighbour.type && neighbour.type.name && stopByHexTypes && stopByHexTypes.length
                                && stopByHexTypes.includes(neighbour.type.name);
                        } catch (e) {
                            console.error(e);
                        }
                    }

                    if (stop) break;

                    // choose next hex
                    const subMap = nxMap[nextHex.y + direction.y];
                    if (!subMap) break;

                    if (direction.y == 0) {
                        nextHex = subMap[nextHex.x + direction.x]; // horizontal shift
                    } else if (direction.x > 0) {
                        nextHex = Object.values(subMap).reduce((h1, h2) => h1.x > h2.x ? h1 : h2);
                    } else if (direction.x < 0) {
                        nextHex = Object.values(subMap).reduce((h1, h2) => h1.x < h2.x ? h1 : h2);
                    } else {
                        nextHex = subMap[nextHex.x];
                    }

                    lengthLimit--;

                    // check direction change
                    if (random() <= directionChangeProbability) {
                        const dthrowx = random() <= 0.5, newDirection = {};
                        newDirection.x = dthrowx && direction.y != 0 && direction.x != 0 ? 0 :
                            dthrowx && direction.y != 0 && direction.x == 0 ? (random() <= 0.5 ? -1 : 1) :
                                direction.x;

                        newDirection.y = !dthrowx && direction.x !== 0 && direction.y !== 0 ? 0 :
                            !dthrowx && direction.x != 0 && direction.y == 0 ? (random() <= 0.5 ? -1 : 1) :
                                direction.y;

                        direction = newDirection;
                    }
                }

                return HEXS;
            },
            generateHexTypeForPath : (riverMode, noHexTypeChance = 0) => {
                if (riverMode) {
                    return random() < CONFIG.MAP.RIVER.deepWaterProbability ?
                        CONFIG.HEX.TYPES.DEEP_WATER : CONFIG.HEX.TYPES.SHALLOW_WATER;
                } else {
                    return random() <= noHexTypeChance ? null : Controller.selectRandomType();
                }
            },
            /**
             * Generate function that generates an array {@linkcode FUNCTION_DATA.HEXS} of coordinates for a random "line" on a map.
             * @param argumentDelta value of argument increment, default = 1.
             * @returns {@linkcode FUNCTION_DATA}
             */
            getLinearFunction : argumentDelta => {
                const FUNCTION_DATA = {};
                FUNCTION_DATA.functionOfY = random() <= 0.5;
                const size = FUNCTION_DATA.functionOfY ? CONFIG.MAP.WIDTH : CONFIG.MAP.HEIGHT;

                FUNCTION_DATA.kPositive = random() <= 0.5;
                FUNCTION_DATA.kMax = 0.75 * size;
                FUNCTION_DATA.K = Controller.getRandomBetween(1, FUNCTION_DATA.kMax);
                FUNCTION_DATA.dxMin = FUNCTION_DATA.kPositive ? 0 : 0.2 * CONFIG.MAP.WIDTH;
                FUNCTION_DATA.dyMin = FUNCTION_DATA.kPositive ? 0 : 0.2 * CONFIG.MAP.HEIGHT;
                FUNCTION_DATA.dxMax = FUNCTION_DATA.kPositive ? 0.8 * CONFIG.MAP.WIDTH : CONFIG.MAP.WIDTH;
                FUNCTION_DATA.dyMax = FUNCTION_DATA.kPositive ? 0.8 * CONFIG.MAP.HEIGHT : CONFIG.MAP.HEIGHT;
                FUNCTION_DATA.dx = FUNCTION_DATA.functionOfY ? 0 : Math.floor(Controller.getRandomBetween(FUNCTION_DATA.dxMin, FUNCTION_DATA.dxMax));
                FUNCTION_DATA.dy = FUNCTION_DATA.functionOfY ? Math.floor(Controller.getRandomBetween(FUNCTION_DATA.dyMin, FUNCTION_DATA.dyMax)) : 0;
                FUNCTION_DATA.generate = hexTypeGeneratorMethod => {
                    FUNCTION_DATA.HEXS = {};
                    let _x, _y;
                    for (let i = 0; i < size; i += (argumentDelta || 1)) {
                        const func = Math.floor(i / FUNCTION_DATA.K) * (FUNCTION_DATA.kPositive ? 1 : -1);
                        if (FUNCTION_DATA.functionOfY) {
                            _x = i;
                            _y = func;
                        } else {
                            _y = i;
                            _x = func;
                        }

                        _x += FUNCTION_DATA.dx;
                        _y += FUNCTION_DATA.dy;

                        if (FUNCTION_DATA.HEXS[_x] && FUNCTION_DATA.HEXS[_x][_y]) break;
                        if (_x < 0 || _y < 0 || _x >= CONFIG.MAP.WIDTH || _y >= CONFIG.MAP.HEIGHT) continue;
                        if (!FUNCTION_DATA.HEXS[_x])
                            FUNCTION_DATA.HEXS[_x] = {};

                        FUNCTION_DATA.HEXS[_x][_y] = hexTypeGeneratorMethod ? hexTypeGeneratorMethod() : {};
                    }
                }

                return FUNCTION_DATA;
            },
        };
    configForm = Controller.setDefaultConfigForm();
    Controller.applyConfig();
    const board = Map.generate();
    if (configForm.conquestMode === CAP_ZONE.ABSENT || configForm.conquestMode === CAP_ZONE.CENTRAL_CIRCLE) {
        const center = offsetToAxial(Math.floor(board.width / 2), Math.floor(board.height / 2));
        const radius = 2 + Math.floor(random() * 4);
        const points = new Set(DIRS.map(dir => key({
            q: center.q + radius * dir.q,
            r: center.r + radius * dir.r
        })));
        if (configForm.conquestMode === CAP_ZONE.ABSENT) points.add(key(center));
        for (const hex of board.map) {
            if (points.has(key(offsetToAxial(hex.x, hex.y)))) hex.conquestPoint = true;
        }
    }
    return board;
}
