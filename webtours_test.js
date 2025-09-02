import http from 'k6/http';
import { check, group } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend, Rate } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = 'http://webtours.load-test.ru:1080';

// Кастомные метрики
const bookingTrend = new Trend('booking_duration');
const loginFailureRate = new Rate('login_failure_rate');
const bookingFailureRate = new Rate('booking_failure_rate');

// Данные пользователей
const users = [
  { username: 'sofi', password: 'otus' },
  { username: 'sofi', password: 'otus' },
  { username: 'sofi', password: 'otus' },
  { username: 'sofi', password: 'otus' }
];

// Данные для оплаты
const paymentData = [
  {
    firstName: 'John',
    lastName: 'Doe',
    address1: '123 Main St',
    address2: 'Apt 4B',
    pass1: 'passport123',
    creditCard: '1234567890123456',
    expDate: '12/25'
  },
  {
    firstName: 'Jane',
    lastName: 'Smith',
    address1: '456 Oak Ave',
    address2: 'Suite 7',
    pass1: 'passport456',
    creditCard: '9876543210987654',
    expDate: '06/26'
  }
];

export const options = {
  scenarios: {
    webtours_booking: {
      executor: 'shared-iterations',
      exec: 'mainScenario',
      vus: 1,
      iterations: 1,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.1'],
    http_req_duration: ['p(95)<2000'],
    booking_duration: ['p(95)<5000'],
    login_failure_rate: ['rate<0.1'],
    booking_failure_rate: ['rate<0.2'],
  },
};

export function mainScenario() {
  group('webtours_booking_flow', () => {
    // 1. Открытие главной страницы
    openMainPage();
    
    // 2. Получение userSession
    const userSession = getUserSession();
    
    if (userSession) {
      // 3. Вход в систему
      const loginSuccess = loginToSystem(userSession);
      
      if (loginSuccess) {
        // 4. Переход на страницу Flights
        navigateToFlights(userSession);
        
        // 5. Получение формы рейсов и списка городов
        const cities = getFlightForm(userSession);
        
        if (cities && cities.length > 0) {
          // 6. Выбор случайных городов
          const selectedCities = chooseCities(cities);
          
          // 7. Поиск рейсов по выбранным городам
          const flights = findFlights(userSession, selectedCities);
          
          if (flights && flights.length > 0) {
            // 8. Выбор случайного рейса
            const chosenFlight = selectRandomFlight(flights);
            
            if (chosenFlight) {
              // 9. Заполнение деталей рейса
              const flightDetailsSuccess = fillFlightDetails(userSession, chosenFlight);
              
              if (flightDetailsSuccess) {
                // 10. Оплата билета
                const paymentSuccess = processPayment(userSession, chosenFlight);
                
                if (paymentSuccess) {
                  bookingTrend.add(1, { action: 'ticket_purchased' });
                  console.log('Ticket purchased successfully!');
                } else {
                  bookingFailureRate.add(1);
                  console.log('Payment failed');
                }
              }
            }
          }
        }
        
        // 11. Переход на корневую страницу
        navigateToHome();
      } else {
        loginFailureRate.add(1);
      }
    }
  });
}

export function openMainPage() {
  const res = http.get(BASE_URL + '/webtours');
  check(res, {
    'main page loaded successfully': (res) => res.status === 200,
    'main page contains webtours': (res) => res.body.includes('webtours'),
    'main page contains login form': (res) => res.body.includes('login') || res.body.includes('signin'),
  });
  
  console.log(`Main page loaded: ${res.status} - ${res.statusText}`);
  console.log(`Main page body (first 500 chars): ${res.body.substring(0, 500)}`);
  
  // Сохраняем cookies для последующих запросов
  if (res.headers['Set-Cookie']) {
    console.log('Cookies received:', res.headers['Set-Cookie']);
  }
}

export function getUserSession() {
  const res = http.get(BASE_URL + '/cgi-bin/nav.pl?in=home');
  
  check(res, {
    'user session page loaded': (res) => res.status === 200,
  });
  
  // Извлекаем userSession из HTML
  const userSessionMatch = res.body.match(/<input type="hidden" name="userSession" value="([^"]+)"/);
  
  if (userSessionMatch && userSessionMatch[1]) {
    const userSession = userSessionMatch[1];
    console.log(`Полученный userSession: ${userSession}`);
    return userSession;
  } else {
    console.log('Failed to extract userSession');
    return null;
  }
}

export function loginToSystem(userSession) {
  // Выбираем случайного пользователя
  const randomUser = users[Math.floor(Math.random() * users.length)];
  
  console.log(`Attempting login with user: ${randomUser.username}, userSession: ${userSession}`);
  
  // POST запрос для входа в систему
  const loginData = {
    username: randomUser.username,
    password: randomUser.password,
    userSession: userSession,
    login: 'x',
    login: 'y',
    JSFormSubmit: 'off'
  };
  
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  
  const res = http.post(BASE_URL + '/cgi-bin/login.pl', loginData, { headers });
  
  check(res, {
    'login request successful': (res) => res.status === 200,
    'login response contains success indicator': (res) => 
      res.body.includes('User password was correct') || res.body.includes('welcome') || res.body.includes('logout') || res.body.includes('signout'),
    'no login error message': (res) => 
      !res.body.includes('incorrect') && !res.body.includes('invalid') && !res.body.includes('error'),
  });
  
  console.log(`Login response: ${res.status} - ${res.statusText}`);
  console.log(`Login response body (first 500 chars): ${res.body.substring(0, 500)}`);
  
  // Проверяем успешность входа
  const loginSuccess = res.status === 200 && 
    (res.body.includes('User password was correct') || res.body.includes('welcome') || res.body.includes('logout') || res.body.includes('signout')) &&
    !res.body.includes('incorrect') && !res.body.includes('invalid');
  
  if (loginSuccess) {
    console.log(`Successfully logged in as ${randomUser.username}`);
    
    // Сохраняем cookies для последующих запросов
    if (res.headers['Set-Cookie']) {
      console.log('Login cookies received:', res.headers['Set-Cookie']);
    }
  } else {
    console.log(`Login failed for user ${randomUser.username}`);
    console.log(`Response contains 'User password was correct': ${res.body.includes('User password was correct')}`);
    console.log(`Response contains 'welcome': ${res.body.includes('welcome')}`);
    console.log(`Response contains 'logout': ${res.body.includes('logout')}`);
    console.log(`Response contains 'signout': ${res.body.includes('signout')}`);
    console.log(`Response contains 'incorrect': ${res.body.includes('incorrect')}`);
    console.log(`Response contains 'invalid': ${res.body.includes('invalid')}`);
  }
  
  return loginSuccess;
}

export function navigateToFlights(userSession) {
  const res = http.get(BASE_URL + '/cgi-bin/nav.pl?page=menu&in=flights&userSession=' + userSession);
  
  check(res, {
    'flights page loaded': (res) => res.status === 200,
  });
  
  console.log('Navigating to Flights page');
}

export function getFlightForm(userSession) {
  const res = http.get(BASE_URL + '/cgi-bin/reservations.pl?page=welcome&userSession=' + userSession);
  
  check(res, {
    'flight form loaded': (res) => res.status === 200,
  });
  
  // Извлекаем список городов из HTML
  const cityMatches = res.body.match(/<option.*?value="([^"]+)".*?>/g);
  const cities = [];
  
  if (cityMatches) {
    cityMatches.forEach(match => {
      const valueMatch = match.match(/value="([^"]+)"/);
      if (valueMatch && valueMatch[1] && valueMatch[1].trim() !== '') {
        cities.push(valueMatch[1]);
      }
    });
  }
  
  console.log(`Available cities: ${cities.join(', ')}`);
  return cities;
}

export function chooseCities(cities) {
  const rnd = Math.floor(Math.random() * cities.length);
  let depart = cities[rnd];
  let arrive = depart;
  
  // Если только один город, используем его для отправления и прибытия
  if (cities.length > 1) {
    while (arrive === depart) {
      arrive = cities[Math.floor(Math.random() * cities.length)];
    }
  }
  
  console.log(`Выбранный город отправления: ${depart}`);
  console.log(`Выбранный город прибытия: ${arrive}`);
  
  return {
    depart: depart,
    arrive: arrive
  };
}

export function findFlights(userSession, selectedCities) {
  // Создаем данные для form-urlencoded
  const flightData = [
    `userSession=${userSession}`,
    `depart=${selectedCities.depart}`,
    `arrive=${selectedCities.arrive}`,
    `advanceDiscount=0`,
    `departDate=07/25/2025`,
    `returnDate=07/27/2025`,
    `numPassengers=1`,
    `seatPref=None`,
    `seatType=Coach`,
    `findFlights.x=59`,
    `findFlights.y=10`,
    `.cgifields=roundtrip`,
    `.cgifields=seatType`,
    `.cgifields=seatPref`
  ].join('&');
  
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  
  console.log(`Searching flights from ${selectedCities.depart} to ${selectedCities.arrive}`);
  console.log(`Flight search data:`, flightData);
  
  const res = http.post(BASE_URL + '/cgi-bin/reservations.pl', flightData, { headers });
  
  check(res, {
    'flights search successful': (res) => res.status === 200,
  });
  
  console.log(`Flight search response: ${res.status} - ${res.statusText}`);
  console.log(`Flight search response body (first 1000 chars): ${res.body.substring(0, 1000)}`);
  
  // Извлекаем список рейсов
  const flightMatches = res.body.match(/<input[^>]*?name="outboundFlight"[^>]*?value="([^"]+)"[^>]*?>/g);
  const flights = [];
  
  if (flightMatches) {
    flightMatches.forEach(match => {
      const valueMatch = match.match(/value="([^"]+)"/);
      if (valueMatch && valueMatch[1]) {
        flights.push(valueMatch[1]);
      }
    });
  }
  
  console.log(`Все найденные рейсы: ${flights.join(', ')}`);
  console.log(`Number of flights found: ${flights.length}`);
  
  return flights;
}

export function selectRandomFlight(flights) {
  if (flights.length === 0) {
    console.log('No flights available');
    return null;
  }
  
  const rnd = Math.floor(Math.random() * flights.length);
  const chosenFlight = flights[rnd];
  
  console.log(`Выбранный рейс: ${chosenFlight}`);
  return chosenFlight;
}

export function fillFlightDetails(userSession, chosenFlight) {
  const flightDetailsData = {
    userSession: userSession,
    outboundFlight: chosenFlight,
    numPassengers: '1',
    advanceDiscount: '0',
    seatType: 'Coach',
    seatPref: 'None',
    reserveFlights: 'x',
    reserveFlights: 'y'
  };
  
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  
  const res = http.post(BASE_URL + '/cgi-bin/reservations.pl', flightDetailsData, { headers });
  
  check(res, {
    'flight details submitted': (res) => res.status === 200,
  });
  
  console.log('Flight details filled successfully');
  return res.status === 200;
}

export function processPayment(userSession, chosenFlight) {
  // Выбираем случайные данные для оплаты
  const randomPayment = paymentData[Math.floor(Math.random() * paymentData.length)];
  
  const paymentFormData = {
    userSession: userSession,
    firstName: randomPayment.firstName,
    lastName: randomPayment.lastName,
    address1: randomPayment.address1,
    address2: randomPayment.address2,
    pass1: randomPayment.pass1,
    creditCard: randomPayment.creditCard,
    expDate: randomPayment.expDate,
    saveCC: 'on',
    oldCCOption: 'on',
    numPassengers: '1',
    seatType: 'Coach',
    seatPref: 'None',
    outboundFlight: chosenFlight,
    advanceDiscount: '0',
    returnFlight: '',
    JSFormSubmit: 'off',
    buyFlights: 'x',
    buyFlights: 'y',
    '.cgifields': 'saveCC'
  };
  
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  
  const res = http.post(BASE_URL + '/cgi-bin/reservations.pl', paymentFormData, { headers });
  
  check(res, {
    'payment successful': (res) => res.status === 200,
  });
  
  console.log('Payment processed successfully');
  return res.status === 200;
}

export function navigateToHome() {
  // Переход на корневую страницу WebTours
  
  const res = http.get(BASE_URL + '/webtours');
  check(res, {
    'returned to home page': (res) => res.status === 200,
  });
  
  console.log('Returned to home page');
}

export default function () {
  mainScenario();
}
