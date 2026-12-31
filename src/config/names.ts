/**
 * Names of generated towns and their roads (Spec 24, Names). Numbers and trees are the commonest street names (Census Bureau's list of 1993, as the National
 * League of Cities quotes it: Second, Third, First, Fourth, Park, Fifth, Main); all else is made up for the look. No list shares a word with another, so that no two
 * roads of a town can come to one name.
 */
const words = (s: string): readonly string[] => s.trim().split(/\s*,\s*/);

export const TOWN_NAMES = {
  /** A town's name: a beginning and an end. (Those that begin with a word on its own take an end that is one.) */
  begin: words(`Lark, Cotton, Willow, Har, Prairie, Stone, Ash, Mill, Clear, Elder, Fern, Hazel, Birch, Barlow, Wake, Thorn, Hollis, Red, Bell, Brook, Cole, Dun, East, West, North, South, Fox, Glen, Haw, Iron, Juniper,
    King, Lind, Maple, Nor, Oak, Pine, Quail, Rock, Sand, Summer, Tall, Under, Vern, Wal, Winter, Wood, Amber, Bright, Cedar, Dry, Eagle, Flint, Grass, High, Kirk, Long, Marl, Meadow, New`),
  end: words("field, ton, dale, burg, ford, ridge, view, ville, wood, brook, haven, mont, land, grove, crest, well"),
  /** Places hit by well-known tornadoes, and others too well known: never used. */
  never: words(`Ashland, Brookhaven, Brookfield, Brookville, Clearfield, Cedarville, Eastland, Glendale, Harville, Kingsville, Longview, Marlton, Millville, Newton, Norwood, Oakland, Oakfield, Oakville, Oakdale, Oakwood, Plainfield, Parkersburg, Pineville,
    Rockford, Rockville, Rockdale, Smithville, Springfield, Stoneville, Stoughton, Summerville, Westland, Westfield, Westwood, Winterset, Woodland, Woodward, Woodville, Woodford, Moore, Joplin, Greensburg, Barneveld, Mayfield, Greenfield, Marshfield,
    Elkhorn, Fairdale, Andover, Linwood, Vernon, Walton, Norton, Belleville, Bellwood, Bellbrook, Northfield, Northwood, Northbrook, Southfield, Southhaven, Easton, Eastwood, Weston, Westbrook, Westville, Kingston, Kingsburg, Kirkwood, Kirkland, Highland,
    Newburg, Newland, Newhaven, Redfield, Redwood, Redford, Redland, Glenwood, Glenview, Milton, Milford, Millbrook, Milldale, Harford, Harland, Harwood, Cedarburg, Ashton, Ashford, Ashville, Ashwood, Ashdale, Longwood, Colton, Dunwood, Meadowbrook, Maplewood,
    Pinewood, Pinedale, Pineland, Sandford, Sandton, Waldale, Dayton, Norville, Norland, Norburg, Harburg`),
} as const;

export const ROAD_NAMES = {
  /** A town's mile and half-mile roads, each its own in the whole city; the farthest out are county roads with numbers. */
  main: words(`Harlan, Kessler, Whitcomb, Tillman, Garrison, Mercer, Dalton, Reno, Santa Fe, Depot, Council, Pioneer, Homestead, Territorial, Chisholm, Railroad, Frontier, Western, Eastern, Northern, Southern, Central, Memorial, University, Airport,
    Fairgrounds, Stockyard, Elevator, Mill Creek, Rock Island, Katy, Frisco, Overland, Cimarron, Arapaho, Osage, Pawnee, Caddo, Shawnee, Wichita, Comanche, Kiowa, Cheyenne, Seneca, Cherokee, Chickasaw, Choctaw, Ponca, Kaw, Delaware, Ottawa,
    Quapaw, Peoria, Miami, Ridgeway, Bluff, Prairie View, Sandhill, Sunnylane, Bryant, Hubbard, Danforth, Hefner, Britton, Wilshire, Sorghum, Milo, Threshing, Windmill, Belmont, Coltrane, Eubanks, Portland, Meridian, Rockwell, Hayward, Tyler Hill,
    Kellerman, Brandt, Oberlin, Fenwick, Carver, Dorsey, Ellison, Farrell, Gentry, Holcomb, Ivers, Jessup, Kimball, Landry, Maddox, Norwell, Ogden, Prescott, Quincy, Ramsey, Sutter, Thatcher, Underhill, Vance, Wheeler, Yates, Zimmer, Alden, Boone,
    Crockett, Decatur, Emerson, Fulton, Gaines, Houston, Irving, Kearny, Lamar, Marion, Nolan, Pickett, Rusk, Stanton, Travis, Upton, Victory, Webster, York, Zavala, Atchison, Bonner, Cloud, Doniphan, Ellsworth, Finney, Geary, Hodgeman`),
  /** A small town's main street; where a second highway crosses it in town, that one's, and so on. */
  mainStreet: ["Main Street", "Broadway", "Commercial Street", "State Street"],
  /** Suffixes of the main roads running north and south, east and west. */
  mainSuffix: [["Avenue", "Road"], ["Road", "Road"], ["Boulevard", "Avenue"], ["Avenue", "Boulevard"]],
  /** Streets of an old grid, across the numbered ones; the first are the commonest and nearest the middle. */
  grid: words(`Oak, Elm, Maple, Walnut, Cedar, Pine, Park, Washington, Lincoln, Jefferson, Jackson, Adams, Madison, Cherry, Locust, Ash, Willow, Birch, Mulberry, Pecan, Hickory, Chestnut, Spruce, Sycamore, Poplar, Monroe, Grant, Garfield, Cleveland,
    Harrison, Franklin, Church, School, Mill, Spring, Water, Market, High, Broad, River, Center, College, Union, Liberty, Commerce, Court House, Cottonwood, Redbud, Hackberry, Catalpa, Elder, Juniper, Magnolia, Laurel, Olive, Peach, Plum, Apple,
    Pear, Dogwood, Linden, Beech, Buckeye, Persimmon, Tamarack, Osage Orange, Sumac, Hawthorn, Holly, Cypress, Aspen, Alder, Hazel, Tyler, Polk, Taylor, Fillmore, Pierce, Buchanan, Johnson, Hayes, Arthur, McKinley, Roosevelt, Taft, Wilson, Harding,
    Coolidge, Hoover, Truman, Kansas, Texas, Oklahoma, Missouri, Iowa, Nebraska, Colorado, Dakota, Arkansas, Louisiana, Illinois, Indiana, Ohio, Kentucky, Tennessee, Virginia, Georgia, Carolina, Bell, Clark, Baker, Mason, Miller, Cooper, Porter, Sherman`),
  /** Newer neighborhoods: each tile has a theme, whose first words go with the second ones ("Quail Hollow"). */
  themes: [
    words("Quail, Heron, Falcon, Meadowlark, Cardinal, Bobwhite, Kestrel, Oriole, Pheasant, Bluebird, Sparrow, Whippoorwill, Mallard, Killdeer"),
    words("Mustang, Palomino, Appaloosa, Pinto, Bridle, Saddle, Stirrup, Bronco, Morgan, Paddock, Derby, Preakness, Belmar, Remuda"),
    words("Fairway, Greenbriar, Augusta, Pinehurst, Masters, Muirfield, Troon, Turnberry, Oakmont, Merion, Carnoustie, Cypress Point, Doral, Firestone"),
    words("Topaz, Garnet, Opal, Amethyst, Jasper, Onyx, Agate, Sapphire, Emerald, Crystal, Amber, Pearl, Coral, Jade"),
    words("Windsor, Canterbury, Stratford, Nottingham, Cambridge, Oxford, Devonshire, Yorkshire, Sherwood, Kensington, Wellington, Buckingham, Bristol, Coventry"),
    words("Aspen Leaf, Breckenridge, Vail, Telluride, Durango, Keystone, Estes, Snowmass, Cimarron Ridge, Leadville, Gunnison, Silverton, Crested, Steamboat"),
    words("Bluestem, Switchgrass, Buffalo, Indian Grass, Coneflower, Sunflower, Primrose, Clover, Yarrow, Milkweed, Larkspur, Wheatland, Gamagrass, Sage"),
    words("Deer, Fox, Elk, Antelope, Bison, Badger, Beaver, Otter, Coyote, Raccoon, Rabbit, Bobcat, Wolf, Fawn"),
    words("Napa, Sonoma, Bordeaux, Burgundy, Chablis, Merlot, Riesling, Tuscany, Vineyard, Chianti, Chardonnay, Zinfandel, Cabernet, Rhone"),
    words("Heather, Lilac, Rose, Violet, Iris, Daisy, Jasmine, Marigold, Azalea, Camellia, Dahlia, Honeysuckle, Lavender, Wisteria"),
    words("Yale, Princeton, Harvard, Dartmouth, Cornell, Columbia, Stanford, Purdue, Vanderbilt, Rutgers, Baylor, Tulane, Duke, Auburn"),
    words("Harbor, Lakeshore, Schooner, Mariner, Regatta, Anchor, Lighthouse, Clipper, Compass, Windward, Seabrook, Captain, Mainsail, Bayside"),
    words("Conestoga, Wagon, Buckboard, Homesteader, Trailhead, Prairie Schooner, Oxbow, Stagecoach, Drover, Longhorn, Lariat, Chuckwagon, Settler, Sodbuster"),
    words("Linda, Carol, Nancy, Judy, Patricia, Barbara, Susan, Janet, Donna, Sharon, Diane, Karen, Brenda, Peggy"),
    words("Ridgewood, Edgewood, Beechwood, Brentwood, Wildwood, Wedgewood, Boxwood, Cottonwood Park, Driftwood, Elmwood, Greenwood, Hazelwood, Ironwood, Lynnwood"),
    words("Sunrise, Sunset, Moonlight, Starlight, Morningside, Daybreak, Twilight, Aurora, Eventide, Horizon, Skyline, Summit, Vista, Zenith"),
    words("Santa Rosa, San Marcos, El Dorado, Mesa Verde, Del Rio, Laredo, Alamo, Sierra, Mission, Monterey, Rio Grande, Taos, Sedona, Tucson"),
    words("Cobblestone, Flagstone, Brookstone, Limestone, Sandstone, Fieldstone, Millstone, Bluestone, Keystone Arch, Slate, Granite, Marble, Quarry, Boulder"),
  ],
  second: ["", "Creek", "Ridge", "Hollow", "Run", "Meadow", "Glen", "Hill", "Valley", "Grove", "Crossing", "Bend", "Springs", "Point", "Knoll", "Trail", "Landing", "Trace", "Pond", "Terrace"],
  /** So many streets of a tile can have a name of its theme; once all themes are used up, names begin with these. */
  perTile: 32,
  again: ["", "North", "South", "East", "West", "Upper", "Lower", "Old"],
  /** A street that ends in a circle is a Court, one that comes back a Circle; a shorter one than this (m) a Lane, a longer one a Drive (a straight one of the 1950s and 60s a Street). */
  lane: 230,
  /** Streets into land for works (Spec 24, Slice F): each word once in a city, with each of these ends in turn, before the words of `again` go before them. */
  works: ["Industrial", "Commerce", "Enterprise", "Progress", "Foundry", "Machinist", "Warehouse", "Freight", "Assembly", "Supply", "Factory", "Trade", "Anvil", "Lathe", "Pallet", "Boxcar", "Forge", "Tradesman", "Conveyor", "Gantry"],
  worksEnd: ["Drive", "Parkway", "Way", "Court"],
  /** The same for those behind shops. */
  behindShops: ["Professional", "Medical", "Plaza", "Market", "Executive", "Merchant", "Corporate", "Exchange", "Clinic", "Retail", "Chamber", "Ledger", "Concourse", "Arcade", "Gallery", "Guild", "Civic", "Galleria"],
  /** Numbers that real Interstates and US highways have or had (FHWA's and AASHTO's route logs, from memory and on the wide side): none is given to a made-up one. */
  interstates: [140, 155, 164, 165, 169, 170, 171, 172, 173, 174, 175, 176, 178, 179, 180, 181, 182, 184, 185, 189, 190, 191, 193, 194, 195, 196, 197, 199, 240, 241, 244, 246, 255, 264, 265, 266, 269, 270, 271, 272, 274, 275, 276, 277, 278, 279, 280, 281,
    283, 284, 285, 287, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298],
  usHighways: [201, 202, 206, 208, 209, 210, 211, 212, 213, 214, 216, 217, 218, 219, 220, 221, 222, 223, 224, 227, 229, 230, 231, 240, 241, 244, 250, 251, 258, 259, 260, 261, 264, 265, 266, 270, 271, 273, 274, 275, 276, 277, 278, 280, 281, 282, 283, 285, 287,
    288, 290, 295, 299, 301, 302, 309, 310, 311, 312, 319, 320, 321, 322, 330, 331, 340, 341, 350, 360, 366, 370, 371, 377, 378, 380, 383, 385, 390, 395, 396, 399, 400, 401, 410, 411, 412, 421, 422, 425, 430, 431, 440, 441, 450, 460, 463, 466, 485, 491],
} as const;

/** How the storm report says where a place is (Spec 16, Street names). Lengths in m. */
export const NEAR = {
  /** "Near" a road; a crossing counts within so far along it. */
  road: 150,
  crossing: 260,
  /** Two roads meet when the end of one is no farther from the other's middle than this. */
  meet: 16,
  /** Beyond "near" and up to this far: so far from that road. */
  far: 1500,
} as const;
