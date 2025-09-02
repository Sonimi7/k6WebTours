import http from 'k6/http';
import { check, group } from 'k6';
import { Rate } from 'k6/metrics';

// Кастомные метрики для отслеживания ошибок
const yaFailureRate = new Rate('ya_failure_rate');
const wwwFailureRate = new Rate('www_failure_rate');

export const options = {
  scenarios: {
    // Сценарий для ya.ru
    ya_ru: {
      executor: 'ramping-arrival-rate',
      exec: 'yaRuScenario',
      startRate: 0,
      timeUnit: '1m',
      preAllocatedVUs: 10,
      maxVUs: 100,
      stages: [
        // Разгон до 100% профиля (60 запросов в минуту) за 5 минут
        { target: 60, duration: '5m' },
        // Равномерная нагрузка 100% профиля в течение 10 минут
        { target: 60, duration: '10m' },
        // Разгон до 120% профиля (72 запроса в минуту) за 5 минут
        { target: 72, duration: '5m' },
        // Равномерная нагрузка 120% профиля в течение 10 минут
        { target: 72, duration: '10m' },
      ],
    },
    
    // Сценарий для www.ru
    www_ru: {
      executor: 'ramping-arrival-rate',
      exec: 'wwwRuScenario',
      startRate: 0,
      timeUnit: '1m',
      preAllocatedVUs: 20,
      maxVUs: 200,
      stages: [
        // Разгон до 100% профиля (120 запросов в минуту) за 5 минут
        { target: 120, duration: '5m' },
        // Равномерная нагрузка 100% профиля в течение 10 минут
        { target: 120, duration: '10m' },
        // Разгон до 120% профиля (144 запроса в минуту) за 5 минут
        { target: 144, duration: '5m' },
        // Равномерная нагрузка 120% профиля в течение 10 минут
        { target: 144, duration: '10m' },
      ],
    },
  },
  
  thresholds: {
    http_req_failed: ['rate<0.1'],
    http_req_duration: ['p(95)<2000'],
    ya_failure_rate: ['rate<0.1'],
    www_failure_rate: ['rate<0.1'],
  },
  
  // Экспорт метрик в InfluxDB (убираем эту конфигурацию, так как она для k6 Cloud)
};

export function yaRuScenario() {
  group('ya_ru_test', () => {
    const res = http.get('https://ya.ru');
    
    check(res, {
      'ya.ru status is 200': (res) => res.status === 200,
      'ya.ru response time < 2000ms': (res) => res.timings.duration < 2000,
      'ya.ru contains expected content': (res) => res.body.includes('Яндекс'),
    });
    
    if (res.status !== 200) {
      yaFailureRate.add(1);
      console.log(`ya.ru request failed: ${res.status} - ${res.statusText}`);
    } else {
      yaFailureRate.add(0);
    }
  });
}

export function wwwRuScenario() {
  group('www_ru_test', () => {
    const res = http.get('https://www.ru');
    
    check(res, {
      'www.ru status is 200': (res) => res.status === 200,
      'www.ru response time < 2000ms': (res) => res.timings.duration < 2000,
      'www.ru contains expected content': (res) => res.body.includes('www.ru') || res.body.includes('WWW'),
    });
    
    if (res.status !== 200) {
      wwwFailureRate.add(1);
      console.log(`www.ru request failed: ${res.status} - ${res.statusText}`);
    } else {
      wwwFailureRate.add(0);
    }
  });
}

export default function () {
  // Этот метод не используется, так как у нас есть отдельные сценарии
  // Но k6 требует его наличия
}
