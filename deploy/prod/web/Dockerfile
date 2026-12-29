FROM nginx:1.30-alpine
RUN rm /etc/nginx/conf.d/default.conf
COPY park.conf.template /etc/nginx/templates/park.conf.template
COPY dist/ /usr/share/nginx/html/
