import { countWords } from './dem-tu.js';

const box = document.querySelector('#bai-viet');
const out = document.querySelector('#ket-qua');

box.addEventListener('input', () => {
  const n = countWords(box.value);
  const first = box.value.split('.')[0];
  out.innerHTML = `<p>${n} từ</p><p>Câu đầu: ${first}</p>`;
});
