// Questions about Joey, used for the join question and for speed rounds.
// This is only the starting list. After the first launch, edit them at /edit.
//
// Each line: [question, RIGHT answer, wrong, wrong, wrong]

// The join question always comes from these ten. Speed rounds can use them too.
const JOIN = [
  ["What is Joey's full legal name?", "Joseph Charles Kaneski", "Joseph Michael Kaneski", "Joseph James Kaneski", "Joseph Robert Kaneski"],
  ["What is Joey's exact date of birth?", "07/04/2008", "07/14/2008", "06/24/2008", "07/04/2007"],
  ["How tall is Joey?", "6'0", "5'8", "5'10", "6'3"],
  ["What color are Joey's eyes?", "Hazel", "Blue", "Green", "Brown"],
  ["What is Joey's natural hair color?", "Brown", "Black", "Blond", "Red"],
  ["Is Joey right-handed, left-handed or ambidextrous?", "Right-handed", "Left-handed", "Ambidextrous"],
  ["What is Joey's zodiac sign?", "Cancer", "Leo", "Gemini", "Virgo"],
  ["Which elementary schools did Joey attend?", "Roslund or Mehoopany", "Evans Falls or Mill City", "Roslund or Mill City", "Evans Falls or Mehoopany"],
  ["What high school did Joey graduate from?", "Tunkhannock", "Wyalusing", "Lackawanna Trail", "Dallas"],
  ["What year did Joey graduate high school?", "2026", "2024", "2025", "2027"],
];

// Speed rounds only
const SPEED_ONLY = [
  ["What was Joey's very first job?", "Tech Department", "Library", "Grocery store", "Fast food"],
  ["Does Joey drink coffee?", "Yes", "No"],
  ["Does Joey wear glasses or contact lenses?", "No", "Yes"],
  ["Does Joey prefer to shower in the morning or at night?", "Night", "Morning"],
  ["What brand of phone does Joey use?", "Samsung or Google", "Apple or Motorola", "OnePlus or Nokia", "Apple or Samsung"],
  ["What operating system is on Joey's main computer?", "Windows", "macOS", "Linux", "ChromeOS"],
  ["How many monitors does Joey use at his desk?", "Four", "One", "Two", "Three"],
  ["Does Joey sleep with a fan on?", "No", "Yes"],
  ["What is Joey's favorite pizza topping?", "Cheese", "Pepperoni", "Sausage", "Pineapple"],
  ["What is Joey's go-to fast food restaurant?", "McDonald's or Sheetz", "Wendy's or Taco Bell", "Burger King or Wawa", "Subway or Arby's"],
  ["What is Joey's favorite ice cream flavor?", "Vanilla", "Chocolate", "Cookies and cream", "Mint chocolate chip"],
  ["What is Joey's favorite soda?", "Cherry Pepsi", "Dr Pepper", "Mountain Dew", "Root beer"],
  ["What is Joey's favorite candy?", "Mike and Ike", "Skittles", "Sour Patch Kids", "Reese's"],
  ["What is Joey's favorite color?", "Aqua", "Red", "Purple", "Green"],
  ["What is Joey's favorite number?", "1000", "7", "64", "100"],
  ["What is Joey's favorite day of the week?", "Saturday", "Friday", "Sunday", "Wednesday"],
  ["What is Joey's favorite month of the year?", "July", "December", "October", "June"],
  ["What is Joey's favorite holiday?", "4th of July", "Christmas", "Halloween", "Thanksgiving"],
  ["What is the last movie Joey watched in a theater?", "Avengers: Doomsday", "The Super Mario Galaxy Movie", "Toy Story 5", "Supergirl"],
  ["What is Joey's favorite movie of all time?", "The Greatest Showman", "La La Land", "Back to the Future", "Shrek"],
  ["What is Joey's favorite TV show of all time?", "Suits", "The Office", "Breaking Bad", "Stranger Things"],
  ["Who is Joey's favorite musical artist or band?", "The Beatles", "Queen", "Weezer", "Billy Joel"],
  ["What is Joey's favorite video game of all time?", "Spore", "Minecraft", "Super Smash Bros. Ultimate", "Super Mario Galaxy"],
  ["Who is Joey's favorite superhero?", "The Flash", "Batman", "Spider-Man", "Superman"],
  ["What is Joey's favorite book?", "Harry Potter", "Percy Jackson", "The Hunger Games", "The Hobbit"],
  ["What musical instrument can Joey play?", "Trombone", "Trumpet", "Drums", "Saxophone"],
  ["Can Joey swim?", "Yes", "No"],
  ["Can Joey ride a bike?", "No", "Yes"],
  ["Can Joey whistle?", "No", "Yes"],
  ["Can Joey snap his fingers with both hands?", "No", "Yes"],
  ["Has Joey ever broken a bone?", "No", "Yes"],
  ["Has Joey ever had stitches?", "Yes", "No"],
  ["How many U.S. states has Joey visited?", "4", "2", "7", "11"],
  ["What is Joey's favorite city he has ever visited?", "Baltimore", "New York City", "Philadelphia", "Boston"],
  ["Does Joey prefer dogs or cats?", "Cats", "Dogs"],
  ["Does Joey prefer Coke or Pepsi?", "Pepsi", "Coke"],
  ["Does Joey prefer Marvel or DC?", "DC", "Marvel"],
  ["Does Joey prefer texting or calling?", "Texting", "Calling"],
  ["Does Joey prefer summer or winter?", "Winter", "Summer"],
  ["Does Joey prefer pancakes or waffles?", "Waffles", "Pancakes"],
  ["Does Joey prefer chocolate or vanilla?", "Vanilla", "Chocolate"],
  ["Does Joey prefer sneakers or boots?", "Sneakers", "Boots"],
  ["Does Joey prefer physical books or e-books?", "Physical books", "E-books"],
  ["Does Joey prefer indoors or outdoors?", "Indoors", "Outdoors"],
  ["What is Joey's current job title?", "Mobile Expert", "Store Manager", "Tech Specialist", "Sales Associate"],
  ["What is Joey's go-to karaoke song?", "Tequila", "Bohemian Rhapsody", "Sweet Caroline", "Mr. Brightside"],
];

const build = (speedOnly) => ([q, ...options]) => ({ q, options, correct: 0, speedOnly }); // options are shuffled when asked
export const QUESTIONS = [...JOIN.map(build(false)), ...SPEED_ONLY.map(build(true))];
export const JOIN_QUESTIONS = new Set(JOIN.map(([q]) => q));
