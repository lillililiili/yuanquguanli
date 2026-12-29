FROM eclipse-temurin:21-jre
ENV LC_ALL=C.UTF-8
RUN useradd --uid 10001 --no-create-home park
WORKDIR /app
COPY park-server.jar .
USER park
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar park-server.jar"]
