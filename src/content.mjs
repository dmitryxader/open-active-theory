export const github = 'https://github.com/dmitryxader/open-active-theory';
export const brand = 'WEBCRAFT';
export const slogan = 'Сайты любой сложности. Дизайн, разработка и цифровые решения.';

// Все карточки ниже — демонстрационные концепты WEBCRAFT, а не реальные клиентские проекты.
export const studies = [
  ['Brand Experience', 'dispersion', 'e9ae98', 'Brand, Landing, Motion', 'Концепт презентационного сайта бренда: выразительная типографика, динамичная композиция и интерактивные детали.'],
  ['Real Estate', 'star-ring', '88a9d1', 'Real Estate, Catalog, UX', 'Концепт сайта недвижимости с визуальной подачей объектов, удобной структурой каталога и акцентом на заявки.'],
  ['E-commerce', 'gallery', 'd3c7b8', 'Commerce, Product, UI', 'Концепт интернет-магазина: продуктовая витрина, понятная навигация и сценарии покупки.'],
  ['Corporate', 'orbit', 'a3c4b1', 'Corporate, Business, UX', 'Концепт корпоративного сайта для презентации компании, направлений работы и преимуществ.'],
  ['Product Launch', 'slingshot', 'e5ab92', 'Product, Campaign, Motion', 'Концепт промостраницы продукта с последовательным раскрытием преимуществ и выразительной анимацией.'],
  ['Creative Portfolio', 'genesis', 'b4b5bc', 'Portfolio, Creative, Motion', 'Концепт портфолио с акцентом на визуальные материалы, авторский стиль и удобное изучение работ.'],
  ['SaaS Platform', 'dispersion', 'd5b8ae', 'SaaS, Product, UI', 'Концепт сайта цифрового сервиса: объяснение продукта, ключевые функции и ясные точки входа.'],
  ['Architecture', 'slingshot', 'dca391', 'Architecture, Portfolio, UI', 'Концепт сайта архитектурного бюро с крупной визуальной подачей проектов и лаконичной навигацией.'],
  ['Restaurant', 'orbit', 'b2c6b6', 'Food, Local Business, UX', 'Концепт сайта ресторана с меню, атмосферной презентацией и заметными контактными действиями.'],
  ['Education', 'gallery', 'c5becb', 'Education, Content, UX', 'Концепт образовательного проекта: структура программ, полезный контент и удобный путь к записи.'],
  ['Automotive', 'dispersion', '94adca', 'Automotive, Catalog, Motion', 'Концепт сайта автомобильного бренда или дилера с выразительной презентацией моделей.'],
  ['Mobile App', 'star-ring', 'a7b7cb', 'App, Product, Landing', 'Концепт промостраницы мобильного приложения с демонстрацией сценариев и преимуществ продукта.'],
  ['Event', 'slingshot', 'e7b49f', 'Event, Campaign, Interaction', 'Концепт сайта мероприятия с программой, информацией для участников и регистрационным сценарием.'],
  ['Digital Service', 'genesis', 'c6c1be', 'Service, Business, UI', 'Концепт сайта услуги с понятным описанием предложения, этапов работы и формы обращения.']
].map(([name, cover, uiColor, tags, description], index) => ({
  id: `webcraft-concept-${index + 1}`,
  name, slug: name.toLowerCase().replaceAll(' ', '-'), description,
  clientName: 'WEBCRAFT / Концепт',
  completionDate: '2026-12-07T00:00:00.000Z', uiColor, tags,
  priority: index + 1, projectURL: '#contact',
  projectLogo: { url: '/assets/daily/wordmark.png', width: 400, height: 200 },
  // Каждая карточка получает уникальный URL; изображения пока служат временными концептуальными обложками.
  video: { url: `/assets/daily/webcraft-${name.toLowerCase().replaceAll(' ', '-')}.jpg`, thumbnail: `/assets/daily/cover-${cover}.jpg` }
}));
