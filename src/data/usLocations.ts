export interface StateLocation {
  code: string;
  name: string;
  areaCodes: string[];
  cities: string[];
  registryName: string; // e.g. Sunbiz for FL, Texas SOS for TX, etc.
  registryUrl: string;
}

export const US_STATES: StateLocation[] = [
  {
    code: "AL",
    name: "Alabama",
    areaCodes: ["205", "251", "256", "334", "938"],
    registryName: "Alabama Secretary of State",
    registryUrl: "https://arc-sos.state.al.us/CGI/CORPNAME.MBR/INPUT",
    cities: ["Birmingham", "Montgomery", "Huntsville", "Mobile", "Tuscaloosa", "Hoover", "Auburn", "Dothan", "Decatur", "Madison", "Florence", "Gadsden", "Prattville", "Phenix City", "Vestavia Hills"]
  },
  {
    code: "AK",
    name: "Alaska",
    areaCodes: ["907"],
    registryName: "Alaska Division of Corporations",
    registryUrl: "https://www.commerce.alaska.gov/cbp/main/search/entities",
    cities: ["Anchorage", "Fairbanks", "Juneau", "Wasilla", "Sitka", "Ketchikan", "Kenai", "Palmer", "Kodiak", "Bethel"]
  },
  {
    code: "AZ",
    name: "Arizona",
    areaCodes: ["480", "520", "602", "623", "928"],
    registryName: "Arizona Corporation Commission",
    registryUrl: "https://ecorp.azcc.gov/EntitySearch/Index",
    cities: ["Phoenix", "Tucson", "Mesa", "Chandler", "Scottsdale", "Glendale", "Gilbert", "Tempe", "Peoria", "Surprise", "Yuma", "Avondale", "Flagstaff", "Goodyear", "Lake Havasu City", "Buckeye"]
  },
  {
    code: "AR",
    name: "Arkansas",
    areaCodes: ["479", "501", "870"],
    registryName: "Arkansas Secretary of State",
    registryUrl: "https://www.sos.arkansas.gov/corps/search_all.php",
    cities: ["Little Rock", "Fayetteville", "Fort Smith", "Springdale", "Jonesboro", "Rogers", "Conway", "North Little Rock", "Bentonville", "Pine Bluff", "Hot Springs", "Benton", "Sherwood"]
  },
  {
    code: "CA",
    name: "California",
    areaCodes: ["213", "310", "323", "408", "415", "510", "619", "650", "714", "818", "858", "916", "949"],
    registryName: "California Secretary of State (bizfile)",
    registryUrl: "https://bizfileonline.sos.ca.gov/search/business",
    cities: ["Los Angeles", "San Diego", "San Jose", "San Francisco", "Fresno", "Sacramento", "Long Beach", "Oakland", "Bakersfield", "Anaheim", "Santa Ana", "Riverside", "Irvine", "Stockton", "Chula Vista", "Fremont", "San Bernardino", "Modesto", "Fontana", "Oxnard", "Moreno Valley", "Huntington Beach", "Glendale", "Santa Clarita", "Garden Grove", "Oceanside", "Rancho Cucamonga", "Santa Rosa", "Ontario", "Corona"]
  },
  {
    code: "CO",
    name: "Colorado",
    areaCodes: ["303", "719", "720", "970"],
    registryName: "Colorado Secretary of State",
    registryUrl: "https://www.sos.state.co.us/biz/BusinessEntityCriteriaExt.do",
    cities: ["Denver", "Colorado Springs", "Aurora", "Fort Collins", "Lakewood", "Thornton", "Arvada", "Westminster", "Pueblo", "Centennial", "Boulder", "Greeley", "Longmont", "Loveland", "Broomfield", "Grand Junction", "Castle Rock"]
  },
  {
    code: "CT",
    name: "Connecticut",
    areaCodes: ["203", "475", "860", "959"],
    registryName: "Connecticut Business Registry (CONCORD)",
    registryUrl: "https://service.ct.gov/business/s/onlinebusinesssearch",
    cities: ["Bridgeport", "Stamford", "New Haven", "Hartford", "Waterbury", "Norwalk", "Danbury", "New Britain", "West Hartford", "Greenwich", "Hamden", "Meriden", "Bristol", "Manchester", "Milford"]
  },
  {
    code: "DE",
    name: "Delaware",
    areaCodes: ["302"],
    registryName: "Delaware Division of Corporations",
    registryUrl: "https://icis.corp.delaware.gov/Ecorp/EntitySearch/NameSearch.aspx",
    cities: ["Wilmington", "Dover", "Newark", "Middletown", "Smyrna", "Milford", "Seaford", "Georgetown", "Elsmere", "New Castle"]
  },
  {
    code: "DC",
    name: "District of Columbia",
    areaCodes: ["202"],
    registryName: "DC Dept of Consumer and Regulatory Affairs",
    registryUrl: "https://corponline.dcra.dc.gov/",
    cities: ["Washington", "Georgetown", "Capitol Hill", "Adams Morgan", "Dupont Circle", "Anacostia", "Navy Yard", "Foggy Bottom"]
  },
  {
    code: "FL",
    name: "Florida",
    areaCodes: ["305", "321", "352", "386", "407", "561", "727", "772", "786", "813", "850", "863", "904", "941", "954"],
    registryName: "Florida Division of Corporations (Sunbiz)",
    registryUrl: "https://search.sunbiz.org/Inquiry/CorporationSearch/ByName",
    cities: ["Miami", "Orlando", "Tampa", "Jacksonville", "St. Petersburg", "Hialeah", "Fort Lauderdale", "Cape Coral", "Tallahassee", "Pembroke Pines", "Hollywood", "Gainesville", "Miramar", "Coral Springs", "Clearwater", "Palm Bay", "Pompano Beach", "West Palm Beach", "Lakeland", "Boca Raton", "Deltona", "Daytona Beach", "Naples", "Sarasota", "Fort Myers", "Kissimmee", "Port St. Lucie", "Pensacola"]
  },
  {
    code: "GA",
    name: "Georgia",
    areaCodes: ["404", "470", "478", "678", "706", "770", "912"],
    registryName: "Georgia Secretary of State Corporations Division",
    registryUrl: "https://ecorp.sos.ga.gov/BusinessSearch",
    cities: ["Atlanta", "Augusta", "Columbus", "Macon", "Savannah", "Athens", "Sandy Springs", "Roswell", "Johns Creek", "Albany", "Warner Robins", "Alpharetta", "Marietta", "Valdosta", "Smyrna", "Dunwoody", "Gainesville", "Newnan", "Rome", "Peachtree City"]
  },
  {
    code: "HI",
    name: "Hawaii",
    areaCodes: ["808"],
    registryName: "Hawaii Business Registration Division (BBE)",
    registryUrl: "https://hbe.ehawaii.gov/documents/search.html",
    cities: ["Honolulu", "Pearl City", "Hilo", "Kailua", "Waipahu", "Kaneohe", "Mililani", "Kahului", "Kapolei", "Kihei", "Lihue", "Lahaina"]
  },
  {
    code: "ID",
    name: "Idaho",
    areaCodes: ["208", "986"],
    registryName: "Idaho Secretary of State",
    registryUrl: "https://sosbiz.idaho.gov/search/business",
    cities: ["Boise", "Meridian", "Nampa", "Idaho Falls", "Caldwell", "Pocatello", "Coeur d'Alene", "Twin Falls", "Post Falls", "Lewiston", "Eagle", "Kuna", "Rexburg"]
  },
  {
    code: "IL",
    name: "Illinois",
    areaCodes: ["217", "224", "309", "312", "618", "630", "708", "773", "815", "847"],
    registryName: "Illinois Secretary of State Business Services",
    registryUrl: "https://apps.ilsos.gov/corporatellc/",
    cities: ["Chicago", "Aurora", "Naperville", "Joliet", "Rockford", "Springfield", "Elgin", "Peoria", "Champaign", "Waukegan", "Cicero", "Bloomington", "Arlington Heights", "Evanston", "Decatur", "Schaumburg", "Bolingbrook", "Palatine", "Skokie", "Des Plaines"]
  },
  {
    code: "IN",
    name: "Indiana",
    areaCodes: ["219", "260", "317", "765", "812"],
    registryName: "Indiana Secretary of State (INBiz)",
    registryUrl: "https://bsd.sos.in.gov/publicbusinesssearch",
    cities: ["Indianapolis", "Fort Wayne", "Evansville", "South Bend", "Carmel", "Fishers", "Bloomington", "Hammond", "Gary", "Lafayette", "Muncie", "Noblesville", "Terre Haute", "Greenwood", "Kokomo", "Elkhart"]
  },
  {
    code: "IA",
    name: "Iowa",
    areaCodes: ["319", "515", "563", "641", "712"],
    registryName: "Iowa Secretary of State Business Entities",
    registryUrl: "https://sos.iowa.gov/search/business/search.aspx",
    cities: ["Des Moines", "Cedar Rapids", "Davenport", "Sioux City", "Iowa City", "Waterloo", "Ames", "West Des Moines", "Council Bluffs", "Dubuque", "Ankeny", "Urbandale", "Cedar Falls"]
  },
  {
    code: "KS",
    name: "Kansas",
    areaCodes: ["316", "620", "785", "913"],
    registryName: "Kansas Secretary of State Business Search",
    registryUrl: "https://www.kansas.gov/bess/flow/setup/search",
    cities: ["Wichita", "Overland Park", "Kansas City", "Olathe", "Topeka", "Lawrence", "Shawnee", "Manhattan", "Lenexa", "Salina", "Hutchinson", "Leavenworth", "Leawood", "Dodge City"]
  },
  {
    code: "KY",
    name: "Kentucky",
    areaCodes: ["270", "502", "606", "859"],
    registryName: "Kentucky Secretary of State FastTrack",
    registryUrl: "https://web.sos.ky.gov/ftsearch/",
    cities: ["Louisville", "Lexington", "Bowling Green", "Owensboro", "Covington", "Richmond", "Georgetown", "Florence", "Hopkinsville", "Nicholasville", "Elizabethtown", "Henderson", "Frankfort", "Paducah"]
  },
  {
    code: "LA",
    name: "Louisiana",
    areaCodes: ["225", "318", "337", "504", "985"],
    registryName: "Louisiana Secretary of State (geauxBIZ)",
    registryUrl: "https://coraweb.sos.la.gov/commercialsearch/commercialsearch.aspx",
    cities: ["New Orleans", "Baton Rouge", "Shreveport", "Lafayette", "Lake Charles", "Kenner", "Bossier City", "Monroe", "Alexandria", "Houma", "Marrero", "New Iberia", "Slidell", "Ruston"]
  },
  {
    code: "ME",
    name: "Maine",
    areaCodes: ["207"],
    registryName: "Maine Secretary of State Corporate Search",
    registryUrl: "https://icrs.informe.org/nei-sos-icrs/ICRS?MainPage=x",
    cities: ["Portland", "Lewiston", "Bangor", "South Portland", "Auburn", "Biddeford", "Sanford", "Saco", "Augusta", "Westbrook", "Waterville"]
  },
  {
    code: "MD",
    name: "Maryland",
    areaCodes: ["240", "301", "410", "443", "667"],
    registryName: "Maryland Business Express (SDAT)",
    registryUrl: "https://egov.maryland.gov/BusinessExpress/EntitySearch",
    cities: ["Baltimore", "Frederick", "Rockville", "Gaithersburg", "Bowie", "Hagerstown", "Annapolis", "College Park", "Salisbury", "Laurel", "Bethesda", "Silver Spring", "Columbia", "Towson", "Ellicott City"]
  },
  {
    code: "MA",
    name: "Massachusetts",
    areaCodes: ["339", "351", "413", "508", "617", "774", "781", "857", "978"],
    registryName: "Massachusetts Secretary of the Commonwealth",
    registryUrl: "https://corp.sec.state.ma.us/corpweb/corpsearch/CorpSearch.aspx",
    cities: ["Boston", "Worcester", "Springfield", "Cambridge", "Lowell", "Brockton", "Quincy", "Lynn", "New Bedford", "Fall River", "Newton", "Lawrence", "Somerville", "Framingham", "Waltham", "Malden", "Brookline", "Plymouth"]
  },
  {
    code: "MI",
    name: "Michigan",
    areaCodes: ["231", "248", "269", "313", "517", "586", "616", "734", "810", "906", "989"],
    registryName: "Michigan LARA Corporations Online Filing System",
    registryUrl: "https://cofs.lara.state.mi.us/Search/Search",
    cities: ["Detroit", "Grand Rapids", "Warren", "Sterling Heights", "Ann Arbor", "Lansing", "Flint", "Dearborn", "Livonia", "Troy", "Westland", "Farmington Hills", "Kalamazoo", "Wyoming", "Southfield", "Rochester Hills", "Pontiac"]
  },
  {
    code: "MN",
    name: "Minnesota",
    areaCodes: ["218", "320", "507", "612", "651", "763", "952"],
    registryName: "Minnesota Secretary of State Business Filings",
    registryUrl: "https://mblsportal.sos.state.mn.us/Business/Search",
    cities: ["Minneapolis", "Saint Paul", "Rochester", "Bloomington", "Duluth", "Brooklyn Park", "Plymouth", "Woodbury", "Lakeville", "Blaine", "Maple Grove", "St. Cloud", "Eagan", "Burnsville", "Eden Prairie", "Coon Rapids"]
  },
  {
    code: "MS",
    name: "Mississippi",
    areaCodes: ["228", "601", "662", "769"],
    registryName: "Mississippi Secretary of State Business Services",
    registryUrl: "https://corp.sos.ms.gov/corp/portal/c/page/corpBusinessIdSearch/portal.aspx",
    cities: ["Jackson", "Gulfport", "Southaven", "Hattiesburg", "Biloxi", "Tupelo", "Olive Branch", "Meridian", "Clinton", "Pearl", "Madison", "Starkville", "Oxford", "Brandon"]
  },
  {
    code: "MO",
    name: "Missouri",
    areaCodes: ["314", "417", "573", "636", "660", "816"],
    registryName: "Missouri Secretary of State Business Entities",
    registryUrl: "https://bsd.sos.mo.gov/BusinessEntity/BESearch.aspx",
    cities: ["Kansas City", "Saint Louis", "Springfield", "Columbia", "Independence", "Lee's Summit", "O'Fallon", "Saint Joseph", "Saint Charles", "Blue Springs", "Chesterfield", "Florissant", "Jefferson City", "Cape Girardeau"]
  },
  {
    code: "MT",
    name: "Montana",
    areaCodes: ["406"],
    registryName: "Montana Secretary of State Business Search",
    registryUrl: "https://biz.sosmt.gov/search/business",
    cities: ["Billings", "Missoula", "Great Falls", "Bozeman", "Butte", "Helena", "Kalispell", "Belgrade", "Havre", "Anaconda", "Miles City"]
  },
  {
    code: "NE",
    name: "Nebraska",
    areaCodes: ["308", "402", "531"],
    registryName: "Nebraska Secretary of State Corporate Search",
    registryUrl: "https://www.nebraska.gov/sos/corp/corpsearch.cgi",
    cities: ["Omaha", "Lincoln", "Bellevue", "Grand Island", "Kearney", "Fremont", "Hastings", "Norfolk", "North Platte", "Columbus", "Papillion", "La Vista"]
  },
  {
    code: "NV",
    name: "Nevada",
    areaCodes: ["702", "725", "775"],
    registryName: "Nevada Secretary of State (SilverFlume)",
    registryUrl: "https://esos.nv.gov/EntitySearch/OnlineEntitySearch",
    cities: ["Las Vegas", "Henderson", "Reno", "North Las Vegas", "Sparks", "Carson City", "Fernley", "Elko", "Mesquite", "Boulder City", "Pahrump"]
  },
  {
    code: "NH",
    name: "New Hampshire",
    areaCodes: ["603"],
    registryName: "New Hampshire Secretary of State QuickStart",
    registryUrl: "https://quickstart.sos.nh.gov/online/Account/LandingPage",
    cities: ["Manchester", "Nashua", "Concord", "Derry", "Dover", "Rochester", "Salem", "Merrimack", "Hudson", "Londonderry", "Keene", "Portsmouth", "Laconia"]
  },
  {
    code: "NJ",
    name: "New Jersey",
    areaCodes: ["201", "551", "609", "732", "848", "856", "862", "908", "973"],
    registryName: "New Jersey Business Records Service",
    registryUrl: "https://www.njportal.com/DOR/BusinessNameSearch/",
    cities: ["Newark", "Jersey City", "Paterson", "Elizabeth", "Edison", "Woodbridge", "Lakewood", "Toms River", "Hamilton", "Trenton", "Clifton", "Cherry Hill", "Brick", "Camden", "Bayonne", "Passaic", "East Orange", "Hoboken"]
  },
  {
    code: "NM",
    name: "New Mexico",
    areaCodes: ["505", "575"],
    registryName: "New Mexico Secretary of State Business Portal",
    registryUrl: "https://portal.sos.state.nm.us/corps",
    cities: ["Albuquerque", "Las Cruces", "Rio Rancho", "Santa Fe", "Roswell", "Farmington", "Clovis", "Hobbs", "South Valley", "Carlsbad", "Gallup", "Alamogordo", "Los Lunas"]
  },
  {
    code: "NY",
    name: "New York",
    areaCodes: ["212", "315", "347", "516", "518", "585", "607", "631", "646", "716", "718", "845", "914", "917", "929"],
    registryName: "New York Department of State Corporation Search",
    registryUrl: "https://apps.dos.ny.gov/publicInquiry/",
    cities: ["New York City", "Buffalo", "Rochester", "Yonkers", "Syracuse", "Albany", "New Rochelle", "Mount Vernon", "Schenectady", "Utica", "White Plains", "Hempstead", "Troy", "Niagara Falls", "Binghamton", "Freeport", "Valley Stream", "Long Beach"]
  },
  {
    code: "NC",
    name: "North Carolina",
    areaCodes: ["252", "336", "704", "828", "910", "919", "980", "984"],
    registryName: "North Carolina Secretary of State Business Search",
    registryUrl: "https://www.sosnc.gov/search/index/corp",
    cities: ["Charlotte", "Raleigh", "Greensboro", "Durham", "Winston-Salem", "Fayetteville", "Cary", "Wilmington", "High Point", "Concord", "Asheville", "Greenville", "Gastonia", "Apex", "Jacksonville", "Chapel Hill", "Burlington", "Huntersville", "Kannapolis"]
  },
  {
    code: "ND",
    name: "North Dakota",
    areaCodes: ["701"],
    registryName: "North Dakota Secretary of State (FirstStop)",
    registryUrl: "https://firststop.sos.nd.gov/search/business",
    cities: ["Fargo", "Bismarck", "Grand Forks", "Minot", "West Fargo", "Williston", "Dickinson", "Mandan", "Jamestown", "Wahpeton"]
  },
  {
    code: "OH",
    name: "Ohio",
    areaCodes: ["216", "234", "330", "419", "440", "513", "567", "614", "740", "937"],
    registryName: "Ohio Secretary of State Business Search",
    registryUrl: "https://businesssearch.ohiosos.gov/",
    cities: ["Columbus", "Cleveland", "Cincinnati", "Toledo", "Akron", "Dayton", "Parma", "Canton", "Lorain", "Hamilton", "Youngstown", "Springfield", "Kettering", "Elyria", "Lakewood", "Cuyahoga Falls", "Euclid", "Middletown", "Mansfield", "Newark"]
  },
  {
    code: "OK",
    name: "Oklahoma",
    areaCodes: ["405", "539", "580", "918"],
    registryName: "Oklahoma Secretary of State Business Entities",
    registryUrl: "https://www.sos.ok.gov/corp/corpInquiryFind.aspx",
    cities: ["Oklahoma City", "Tulsa", "Norman", "Broken Arrow", "Edmond", "Lawton", "Moore", "Midwest City", "Enid", "Stillwater", "Muskogee", "Bartlesville", "Owasso", "Shawnee", "Ponca City"]
  },
  {
    code: "OR",
    name: "Oregon",
    areaCodes: ["458", "503", "541", "971"],
    registryName: "Oregon Secretary of State Corporation Division",
    registryUrl: "https://sos.oregon.gov/business/Pages/find.aspx",
    cities: ["Portland", "Salem", "Eugene", "Gresham", "Hillsboro", "Beaverton", "Bend", "Medford", "Springfield", "Corvallis", "Albany", "Tigard", "Lake Oswego", "Keizer", "Grants Pass", "Oregon City"]
  },
  {
    code: "PA",
    name: "Pennsylvania",
    areaCodes: ["215", "267", "272", "412", "484", "570", "610", "717", "724", "814", "878"],
    registryName: "Pennsylvania Department of State Business Search",
    registryUrl: "https://www.corporations.pa.gov/search/corpsearch",
    cities: ["Philadelphia", "Pittsburgh", "Allentown", "Reading", "Erie", "Upper Darby", "Scranton", "Bethlehem", "Lower Merion", "Bensalem", "Lancaster", "Millcreek", "Harrisburg", "Altoona", "York", "Penn Hills", "State College", "Wilkes-Barre", "Norristown", "Chester"]
  },
  {
    code: "RI",
    name: "Rhode Island",
    areaCodes: ["401"],
    registryName: "Rhode Island Department of State Business Search",
    registryUrl: "https://business.sos.ri.gov/CorpWeb/CorpSearch/CorpSearch.aspx",
    cities: ["Providence", "Cranston", "Warwick", "Pawtucket", "East Providence", "Woonsocket", "Coventry", "Cumberland", "North Providence", "South Kingstown", "West Warwick", "Newport"]
  },
  {
    code: "SC",
    name: "South Carolina",
    areaCodes: ["803", "843", "854", "864"],
    registryName: "South Carolina Secretary of State Business Entities",
    registryUrl: "https://businessfilings.sc.gov/BusinessFiling/Entity/Search",
    cities: ["Charleston", "Columbia", "North Charleston", "Mount Pleasant", "Rock Hill", "Greenville", "Summerville", "Goose Creek", "Sumter", "Florence", "Spartanburg", "Hilton Head Island", "Myrtle Beach", "Greer", "Aiken"]
  },
  {
    code: "SD",
    name: "South Dakota",
    areaCodes: ["605"],
    registryName: "South Dakota Secretary of State Corporate Search",
    registryUrl: "https://sosenterprise.sd.gov/businessservices/business/bsearch.aspx",
    cities: ["Sioux Falls", "Rapid City", "Aberdeen", "Brookings", "Watertown", "Mitchell", "Yankton", "Pierre", "Huron", "Spearfish"]
  },
  {
    code: "TN",
    name: "Tennessee",
    areaCodes: ["423", "615", "629", "731", "865", "901", "931"],
    registryName: "Tennessee Secretary of State Business Services",
    registryUrl: "https://tnbear.tn.gov/Ecommerce/FilingSearch.aspx",
    cities: ["Nashville", "Memphis", "Knoxville", "Chattanooga", "Clarksville", "Murfreesboro", "Franklin", "Johnson City", "Jackson", "Hendersonville", "Bartlett", "Kingsport", "Smyrna", "Collierville", "Cleveland", "Brentwood", "Germantown", "Columbia"]
  },
  {
    code: "TX",
    name: "Texas",
    areaCodes: ["210", "214", "254", "281", "325", "361", "409", "430", "432", "469", "512", "713", "737", "806", "817", "830", "832", "903", "915", "936", "940", "956", "972", "979"],
    registryName: "Texas Secretary of State (SOSDirect)",
    registryUrl: "https://mycpa.cpa.state.tx.us/coa/",
    cities: ["Austin", "Houston", "Dallas", "San Antonio", "Fort Worth", "El Paso", "Arlington", "Corpus Christi", "Plano", "Lubbock", "Laredo", "Irving", "Garland", "Frisco", "McKinney", "Amarillo", "Grand Prairie", "Brownsville", "Killeen", "Pasadena", "Mesquite", "McAllen", "Denton", "Waco", "Carrollton", "Midland", "Pearland", "Abilene", "College Station", "Round Rock", "The Woodlands", "League City", "Tyler", "Sugar Land"]
  },
  {
    code: "UT",
    name: "Utah",
    areaCodes: ["385", "435", "801"],
    registryName: "Utah Division of Corporations Business Search",
    registryUrl: "https://secure.utah.gov/bes/",
    cities: ["Salt Lake City", "West Valley City", "Provo", "West Jordan", "Orem", "Sandy", "St. George", "Ogden", "Layton", "South Jordan", "Lehi", "Millcreek", "Taylorsville", "Logan", "Murray", "Draper", "Bountiful", "Riverton", "Spanish Fork"]
  },
  {
    code: "VT",
    name: "Vermont",
    areaCodes: ["802"],
    registryName: "Vermont Secretary of State Corporations Division",
    registryUrl: "https://bizfilings.vermont.gov/online/BusinessInquire/",
    cities: ["Burlington", "South Burlington", "Rutland", "Barre", "Montpelier", "Winooski", "St. Albans", "Essex Junction", "Brattleboro", "Milton", "Hartford"]
  },
  {
    code: "VA",
    name: "Virginia",
    areaCodes: ["276", "434", "540", "571", "703", "757", "804"],
    registryName: "Virginia State Corporation Commission (Clerk's Information System)",
    registryUrl: "https://cis.scc.virginia.gov/",
    cities: ["Virginia Beach", "Norfolk", "Chesapeake", "Richmond", "Newport News", "Alexandria", "Hampton", "Roanoke", "Portsmouth", "Suffolk", "Lynchburg", "Centreville", "Dale City", "Reston", "Arlington", "McLean", "Harrisonburg", "Charlottesville", "Blacksburg", "Leesburg"]
  },
  {
    code: "WA",
    name: "Washington",
    areaCodes: ["206", "253", "360", "425", "509", "564"],
    registryName: "Washington Secretary of State Corporations Search",
    registryUrl: "https://ccfs.sos.wa.gov/#/BusinessSearch",
    cities: ["Seattle", "Spokane", "Tacoma", "Vancouver", "Bellevue", "Kent", "Everett", "Renton", "Spokane Valley", "Federal Way", "Yakima", "Kirkland", "Bellingham", "Kennewick", "Auburn", "Pasco", "Marysville", "Lakewood", "Redmond", "Shoreline", "Richland", "Olympia"]
  },
  {
    code: "WV",
    name: "West Virginia",
    areaCodes: ["304", "681"],
    registryName: "West Virginia Secretary of State Business Organization Search",
    registryUrl: "https://apps.wv.gov/SOS/BusinessEntitySearch/",
    cities: ["Charleston", "Huntington", "Morgantown", "Parkersburg", "Wheeling", "Weirton", "Fairmont", "Martinsburg", "Beckley", "Clarksburg", "South Charleston", "St. Albans"]
  },
  {
    code: "WI",
    name: "Wisconsin",
    areaCodes: ["262", "414", "534", "608", "715", "920"],
    registryName: "Wisconsin Department of Financial Institutions (DFI)",
    registryUrl: "https://www.wdfi.org/apps/CorpSearch/Search.aspx",
    cities: ["Milwaukee", "Madison", "Green Bay", "Kenosha", "Racine", "Appleton", "Waukesha", "Eau Claire", "Oshkosh", "Janesville", "West Allis", "La Crosse", "Sheboygan", "Wauwatosa", "Fond du Lac", "Brookfield", "Wausau"]
  },
  {
    code: "WY",
    name: "Wyoming",
    areaCodes: ["307"],
    registryName: "Wyoming Secretary of State Business Center",
    registryUrl: "https://wyobiz.wyo.gov/Business/FilingSearch.aspx",
    cities: ["Cheyenne", "Casper", "Laramie", "Gillette", "Rock Springs", "Sheridan", "Green River", "Evanston", "Riverton", "Jackson", "Cody"]
  }
];

// Helper to look up a state by code or name
export function getStateLocation(stateCode: string): StateLocation {
  const codeUpper = (stateCode || "").trim().toUpperCase();
  const found = US_STATES.find(s => s.code === codeUpper || s.name.toUpperCase() === codeUpper);
  return found || US_STATES.find(s => s.code === "TX")!; // Defaults to Texas
}

// Generate real verification links for any business
export function generateVerificationLinks(companyName: string, city: string, state: string) {
  const st = getStateLocation(state);
  const qCompany = encodeURIComponent(companyName);
  const qLocation = encodeURIComponent(`${city}, ${st.code}`);
  const qFull = encodeURIComponent(`${companyName} ${city} ${st.code}`);

  return {
    googleMaps: `https://www.google.com/maps/search/?api=1&query=${qFull}`,
    wheree: `https://www.google.com/search?q=${encodeURIComponent(`site:wheree.com "${companyName}" "${city}" ${st.code}`)}`,
    mapquest: `https://www.mapquest.com/search/results?query=${qFull}`,
    dandb: `https://www.google.com/search?q=${encodeURIComponent(`site:dandb.com/businessdirectory OR site:dnb.com "${companyName}" "${city}" ${st.code}`)}`,
    yelp: `https://www.yelp.com/search?find_desc=${qCompany}&find_loc=${qLocation}`,
    yellowpages: `https://www.yellowpages.com/search?search_terms=${qCompany}&geo_location_terms=${qLocation}`,
    bbb: `https://www.bbb.org/search?find_text=${qCompany}&find_loc=${qLocation}`,
    zillow: `https://www.zillow.com/professionals/real-estate-agent-reviews/${encodeURIComponent(`${city}-${st.code}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-"))}/?name=${qCompany}`,
    coldwell: `https://www.google.com/search?q=${encodeURIComponent(`site:coldwellbanker.com "${companyName}" "${city}" ${st.code}`)}`,
    realtor: `https://www.google.com/search?q=${encodeURIComponent(`site:realtor.com "${companyName}" "${city}" ${st.code}`)}`,
    houzz: `https://www.houzz.com/professionals/search?query=${qCompany}&location=${qLocation}`,
    angi: `https://www.google.com/search?q=${encodeURIComponent(`site:angi.com "${companyName}" "${city}" ${st.code}`)}`,
    stateRegistry: st.registryUrl,
    stateRegistryName: st.registryName,
  };
}
