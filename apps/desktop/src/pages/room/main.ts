import { createApp } from 'vue'
import { createPinia } from 'pinia'
import Room from './Room.vue'
import './style.css'
createApp(Room).use(createPinia()).mount('#app')
